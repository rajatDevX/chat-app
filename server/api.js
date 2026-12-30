import express from "express";
import { limitRequests } from "./limits.js";
import { checkPasswordRules, createRoom, findRoom, MAX_ROOM_NAME } from "./Room.js";

// Normal HTTP requests, used before someone is inside a room
export const api = express.Router();
api.use(express.json({ limit: "10kb" }));

api.post("/rooms", limitRequests("newRooms"), async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  if (!name || name.length > MAX_ROOM_NAME) {
    return res.status(400).json({ error: `Room name must be 1 to ${MAX_ROOM_NAME} characters.` });
  }
  const problem = checkPasswordRules(password);
  if (problem) return res.status(400).json({ error: problem });

  const approval = req.body.approval !== false; // on, unless the creator turned it off
  res.status(201).json(await createRoom(name, password, approval));
});

api.get("/rooms/:id", limitRequests("roomLookups"), async (req, res) => {
  const room = await findRoom(req.params.id);
  if (!room) return res.status(404).json({ error: "This room does not exist." });
  res.json({
    id: room._id,
    name: room.name,
    hasPassword: Boolean(room.passwordHash),
    approval: Boolean(room.approval),
  });
});

// Express sends every error from the routes above to this function
api.use((err, req, res, next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error("Request failed:", err.message);
  res.status(status).json({ error: "Something went wrong. Please try again." });
});
