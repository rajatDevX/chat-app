import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import express from "express";
import mongoose from "mongoose";
import { Server } from "socket.io";
import { AiError, answerQuestion, explainAiError, summarise } from "./ai.js";
import { finishRequest, reserveRequest } from "./aiUsage.js";
import { limitConnections, trackConnection } from "./limits.js";
import { getRecentMessages, MAX_AI_TEXT, MAX_NAME, MAX_TEXT, Message } from "./Message.js";

// Live mode: the host chooses the port, and this server also sends the React app.
// While coding, Vite sends the React app and expects this server on port 3001.
const LIVE = process.env.NODE_ENV === "production";
const PORT = (LIVE && process.env.PORT) || 3001;
const CLIENT_FOLDER = fileURLToPath(new URL("../client/dist", import.meta.url));
const HISTORY_LIMIT = 50;
const DB_TIMEOUT_MS = 5000;

const TYPING_GAP_MS = 1000;

const AI_CONTEXT_MESSAGES = 30;
const SUMMARY_MESSAGES = 100;
const MIN_SUMMARY_MESSAGES = 5;
const AI_MENTION = /(^|\s)@ai\b/i;

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { maxHttpBufferSize: 100_000 }); // 100 KB
io.use(limitConnections);

// Everyone who has joined the room: socket id -> name
const users = new Map();

app.get("/health", (req, res) => {
  res.json({ ok: true, online: users.size });
});

if (LIVE) app.use(express.static(CLIENT_FOLDER));

// Never trust the browser: anything that is not a string becomes empty
function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

// Turns the browser's secret key into an owner id. We save only this hash, so
// someone who can read the database still cannot act as another user.
function getOwner(key) {
  const secret = typeof key === "string" && key.length >= 20 ? key : randomUUID();
  return "owner:" + createHash("sha256").update(secret).digest("hex");
}

// Turn a database document into the shape the client expects. `viewer` is the
// owner id of the person who will see it.
function toChatMessage(doc, viewer) {
  const isOwner = Boolean(doc.owner) && doc.owner === viewer;
  return {
    id: String(doc._id),
    type: "chat",
    name: doc.name,
    text: doc.text,
    time: doc.createdAt.getTime(),
    ai: Boolean(doc.fromAi),
    mine: isOwner && !doc.fromAi,
    canDelete: isOwner, // also true for AI answers to your question
  };
}

async function getHistory(viewer) {
  const docs = await getRecentMessages(HISTORY_LIMIT);
  return docs.map((doc) => toChatMessage(doc, viewer));
}

// Sends a saved message to everyone. Only its owner is told that they may delete it.
function sendToRoom(doc, send) {
  send(io.to(doc.owner), toChatMessage(doc, doc.owner));
  send(io.to("public").except(doc.owner), toChatMessage(doc));
}

// Every AI request goes through here, so the limits always apply
async function useAi(checkAiLimit, work) {
  const wait = checkAiLimit();
  if (wait) throw new AiError(`Too many AI requests. Try again in ${wait}s.`);

  const day = await reserveRequest();
  if (!day) throw new AiError("The AI has reached its limit for today. Try again tomorrow.");

  const usage = { inputTokens: 0, outputTokens: 0 };
  try {
    return await work(usage);
  } finally {
    console.log(`AI tokens: ${usage.inputTokens} in, ${usage.outputTokens} out`);
    await finishRequest(day, usage).catch((err) =>
      console.error("Could not save AI usage:", err.message)
    );
  }
}

// Streams the AI's answer to everyone, then saves it as a normal message
async function answerInRoom(question, checkAiLimit) {
  const room = io.to("public");
  const id = randomUUID(); // names this answer until it is saved
  let started = false;

  try {
    const text = await useAi(checkAiLimit, async (usage) => {
      started = true;
      room.emit("ai-start", { id });
      return answerQuestion({
        question,
        recent: await getRecentMessages(AI_CONTEXT_MESSAGES),
        usage,
        onText: (delta) => room.emit("ai-text", { id, delta }),
        onSearch: () => room.emit("ai-search", { id }),
      });
    });
    const doc = await Message.create({
      name: "AI",
      text: text.slice(0, MAX_AI_TEXT),
      fromAi: true,
      owner: question.owner, // the person who asked may delete the answer
    });
    sendToRoom(doc, (to, message) => to.emit("ai-end", { id, message }));
  } catch (err) {
    if (started) room.emit("ai-end", { id });
    throw err;
  }
}

function sendSystemMessage(text) {
  io.to("public").emit("message", {
    id: randomUUID(),
    type: "system",
    text,
    time: Date.now(),
  });
}

// Tell everyone who is online right now
function sendOnlineList() {
  const list = [...users].map(([id, name]) => ({ id, name }));
  io.to("public").emit("online", list);
}

io.on("connection", (socket) => {
  const { checkMessageLimit, checkDeleteLimit, checkAiLimit } = trackConnection(socket);
  const owner = getOwner(socket.handshake.auth.key);
  let lastTyping = 0;

  socket.on("join", async (rawName) => {
    const name = clean(rawName).slice(0, MAX_NAME);
    if (!name || users.has(socket.id)) return;

    users.set(socket.id, name);
    // Enter the room before reading history, so no message is missed in between
    socket.join(["public", owner]);
    sendSystemMessage(`${name} joined`);
    sendOnlineList();

    try {
      socket.emit("history", await getHistory(owner));
    } catch (err) {
      console.error("Could not load history:", err.message);
      socket.emit("notice", "Could not load old messages.");
    }
  });

  // Show "Rahul is typing" to everyone except Rahul
  socket.on("typing", () => {
    const name = users.get(socket.id);
    const now = Date.now();
    if (!name || now - lastTyping < TYPING_GAP_MS) return;

    lastTyping = now;
    socket.to("public").emit("typing", { id: socket.id, name });
  });

  // `ack` tells the sender whether the message was saved
  socket.on("message", async (rawText, ack) => {
    const reply = typeof ack === "function" ? ack : () => {};
    const name = users.get(socket.id);
    const text = clean(rawText);

    if (!name) return reply({ error: "Join the chat first." });
    if (!text) return reply({ error: "Message cannot be empty." });
    if (text.length > MAX_TEXT) {
      return reply({
        error: `Message is too long: ${text.length} characters (max ${MAX_TEXT}).`,
      });
    }

    const wait = checkMessageLimit();
    if (wait) return reply({ error: `Too many messages. Try again in ${wait}s.` });

    let doc;
    try {
      // Save first, then send to everyone
      doc = await Message.create({ name, text, owner });
      sendToRoom(doc, (to, message) => to.emit("message", { ...message, senderId: socket.id }));
      reply({ ok: true });
    } catch (err) {
      console.error("Could not save message:", err.message);
      return reply({ error: "Message could not be saved. Please try again." });
    }

    if (AI_MENTION.test(text)) {
      try {
        await answerInRoom(doc, checkAiLimit);
      } catch (err) {
        socket.emit("notice", explainAiError(err));
      }
    }
  });

  // The database deletes it only if both the id and the owner match
  socket.on("delete", async (id, ack) => {
    const reply = typeof ack === "function" ? ack : () => {};
    if (!users.has(socket.id)) return reply({ error: "Join the chat first." });
    if (typeof id !== "string" || !mongoose.isValidObjectId(id)) {
      return reply({ error: "Message not found." });
    }
    const wait = checkDeleteLimit();
    if (wait) return reply({ error: `Too many deletes. Try again in ${wait}s.` });

    try {
      const doc = await Message.findOneAndDelete({ _id: id, owner });
      if (!doc) return reply({ error: "You can only delete your own messages." });
      io.to("public").emit("deleted", { id });
      reply({ ok: true });
    } catch (err) {
      console.error("Could not delete message:", err.message);
      reply({ error: "Message could not be deleted. Please try again." });
    }
  });

  // "Catch me up": only the user who asked gets the summary
  socket.on("summary", async (ack) => {
    if (typeof ack !== "function") return;
    if (!users.has(socket.id)) return ack({ error: "Join the chat first." });

    try {
      const recent = await getRecentMessages(SUMMARY_MESSAGES);
      if (recent.length < MIN_SUMMARY_MESSAGES) {
        return ack({ error: "There are too few messages to summarise yet." });
      }
      const text = await useAi(checkAiLimit, (usage) => summarise({ recent, usage }));
      ack({ text, count: recent.length });
    } catch (err) {
      ack({ error: explainAiError(err) });
    }
  });

  socket.on("disconnect", () => {
    const name = users.get(socket.id);
    if (!name) return;

    users.delete(socket.id);
    sendSystemMessage(`${name} left`);
    sendOnlineList();
  });
});

// Connect to the database first, then start accepting users
if (!process.env.MONGODB_URI) {
  console.error("MONGODB_URI is missing. Copy server/.env.example to server/.env and set it.");
  process.exit(1);
}

try {
  mongoose.set("bufferTimeoutMS", DB_TIMEOUT_MS);
  await mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: DB_TIMEOUT_MS,
  });
  console.log("Connected to MongoDB");
} catch (err) {
  console.error("Could not connect to MongoDB:", err.message);
  process.exit(1);
}

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
