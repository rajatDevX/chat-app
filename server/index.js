import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import express from "express";
import mongoose from "mongoose";
import { Server } from "socket.io";
import { MAX_NAME, MAX_TEXT, Message } from "./Message.js";

const PORT = 3001; // must match the proxy in client/vite.config.js
const HISTORY_LIMIT = 50;
const DB_TIMEOUT_MS = 5000;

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
  };
}

async function getHistory() {
  // Newest 50 first, then reversed so the oldest is on top
  const docs = await Message.find().sort({ _id: -1 }).limit(HISTORY_LIMIT).lean();
  return docs.reverse().map(toChatMessage);
}

function sendSystemMessage(text) {
  io.to("public").emit("message", {
    id: randomUUID(),
    type: "system",
    text,
    time: Date.now(),
  });
}

io.on("connection", (socket) => {
  socket.on("join", async (rawName) => {
    const name = clean(rawName).slice(0, MAX_NAME);
    if (!name || users.has(socket.id)) return;

    users.set(socket.id, name);
    // Enter the room before reading history, so no message is missed in between
    socket.join("public");
    sendSystemMessage(`${name} joined`);
    io.to("public").emit("online", users.size);

    try {
      socket.emit("history", await getHistory());
    } catch (err) {
      console.error("Could not load history:", err.message);
      socket.emit("history-error", "Could not load old messages.");
    }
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

    try {
      // Save first, then send to everyone
      const doc = await Message.create({ name, text });
      io.to("public").emit("message", { ...toChatMessage(doc), senderId: socket.id });
      reply({ ok: true });
    } catch (err) {
      console.error("Could not save message:", err.message);
      reply({ error: "Message could not be saved. Please try again." });
    }
  });

  socket.on("disconnect", () => {
    const name = users.get(socket.id);
    if (!name) return;

    users.delete(socket.id);
    sendSystemMessage(`${name} left`);
    io.to("public").emit("online", users.size);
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
