import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import express from "express";
import { Server } from "socket.io";

const PORT = 3001; // must match the proxy in client/vite.config.js
const MAX_NAME = 20;
const MAX_TEXT = 500;

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer);

// Everyone who has joined the room: socket id -> name
const users = new Map();

app.get("/health", (req, res) => {
  res.json({ ok: true, online: users.size });
});

// Never trust the browser: accept only strings, trimmed and cut to a limit
function clean(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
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
  socket.on("join", (rawName) => {
    const name = clean(rawName, MAX_NAME);
    if (!name || users.has(socket.id)) return;

    users.set(socket.id, name);
    socket.join("public");
    sendSystemMessage(`${name} joined`);
    io.to("public").emit("online", users.size);
  });

  socket.on("message", (rawText) => {
    const name = users.get(socket.id);
    const text = clean(rawText, MAX_TEXT);
    if (!name || !text) return;

    io.to("public").emit("message", {
      id: randomUUID(),
      type: "chat",
      senderId: socket.id,
      name,
      text,
      time: Date.now(),
    });
  });

  socket.on("disconnect", () => {
    const name = users.get(socket.id);
    if (!name) return;

    users.delete(socket.id);
    sendSystemMessage(`${name} left`);
    io.to("public").emit("online", users.size);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
