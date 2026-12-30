import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import express from "express";
import mongoose from "mongoose";
import { Server } from "socket.io";
import { api } from "./api.js";
import { countOnline, startChat } from "./chat.js";
import { limitConnections } from "./limits.js";

// Live mode: the host chooses the port, and this server also sends the React app.
// While coding, Vite sends the React app and expects this server on port 3001.
const LIVE = process.env.NODE_ENV === "production";
const PORT = (LIVE && process.env.PORT) || 3001;
const CLIENT_FOLDER = fileURLToPath(new URL("../client/dist", import.meta.url));
const DB_TIMEOUT_MS = 5000;

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { maxHttpBufferSize: 100_000 }); // 100 KB
io.use(limitConnections);
startChat(io);

app.get("/health", (req, res) => {
  res.json({ ok: true, online: countOnline() });
});

app.use("/api", api);

if (LIVE) {
  app.use(express.static(CLIENT_FOLDER));
  // A shared room link opens the same React app
  app.get("/room/:id", (req, res) => res.sendFile("index.html", { root: CLIENT_FOLDER }));
}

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
