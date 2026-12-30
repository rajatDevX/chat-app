import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import express from "express";
import mongoose from "mongoose";
import { Server } from "socket.io";
import { AiError, answerQuestion, explainAiError, summarise } from "./ai.js";
import { finishRequest, reserveRequest } from "./aiUsage.js";
import { getRecentMessages, MAX_AI_TEXT, MAX_NAME, MAX_TEXT, Message } from "./Message.js";

const PORT = 3001; // must match the proxy in client/vite.config.js
const HISTORY_LIMIT = 50;
const DB_TIMEOUT_MS = 5000;

// Spam protection: each user can send 5 messages in any 10 seconds
const RATE_LIMIT = 5;
const RATE_WINDOW_MS = 10_000;
const TYPING_GAP_MS = 1000;

// The free Gemini plan has limits, so each user gets 3 AI requests per minute.
// The limit for the whole app is in aiUsage.js.
const AI_RATE_LIMIT = 3;
const AI_RATE_WINDOW_MS = 60_000;
const AI_CONTEXT_MESSAGES = 30;
const SUMMARY_MESSAGES = 100;
const MIN_SUMMARY_MESSAGES = 5;
const AI_MENTION = /(^|\s)@ai\b/i;

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);

// Everyone who has joined the room: socket id -> name
const users = new Map();

app.get("/health", (req, res) => {
  res.json({ ok: true, online: users.size });
});

// Never trust the browser: anything that is not a string becomes empty
function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

// Turn a database document into the shape the client expects
function toChatMessage(doc) {
  return {
    id: String(doc._id),
    type: "chat",
    name: doc.name,
    text: doc.text,
    time: doc.createdAt.getTime(),
    ai: Boolean(doc.fromAi),
  };
}

async function getHistory() {
  return (await getRecentMessages(HISTORY_LIMIT)).map(toChatMessage);
}

// Allows `limit` calls in any `windowMs`. Returns 0 if allowed, else seconds to wait.
function createLimiter(limit, windowMs) {
  let times = [];
  return () => {
    const now = Date.now();
    times = times.filter((time) => now - time < windowMs);
    if (times.length >= limit) return Math.ceil((windowMs - (now - times[0])) / 1000);
    times.push(now);
    return 0;
  };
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
    });
    room.emit("ai-end", { id, message: toChatMessage(doc) });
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
  const checkMessageLimit = createLimiter(RATE_LIMIT, RATE_WINDOW_MS);
  const checkAiLimit = createLimiter(AI_RATE_LIMIT, AI_RATE_WINDOW_MS);
  let lastTyping = 0;

  socket.on("join", async (rawName) => {
    const name = clean(rawName).slice(0, MAX_NAME);
    if (!name || users.has(socket.id)) return;

    users.set(socket.id, name);
    // Enter the room before reading history, so no message is missed in between
    socket.join("public");
    sendSystemMessage(`${name} joined`);
    sendOnlineList();

    try {
      socket.emit("history", await getHistory());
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
      doc = await Message.create({ name, text });
      io.to("public").emit("message", { ...toChatMessage(doc), senderId: socket.id });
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

httpServer.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
