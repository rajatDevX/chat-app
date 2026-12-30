import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { AiError, answerQuestion, explainAiError, summarise } from "./ai.js";
import { finishRequest, reserveRequest } from "./aiUsage.js";
import { trackConnection } from "./limits.js";
import {
  getRecentMessages, inRoom, MAX_AI_TEXT, MAX_NAME, MAX_TEXT, Message,
} from "./Message.js";
import {
  addMembers, checkPasswordRules, deleteRoom, findRoom, hashKey, isPasswordRight,
  removeMember, setApproval, setPassword,
} from "./Room.js";

const HISTORY_LIMIT = 50;
const TYPING_GAP_MS = 1000;
const AI_CONTEXT_MESSAGES = 30;
const SUMMARY_MESSAGES = 100;
const MIN_SUMMARY_MESSAGES = 5;
const MAX_WAITING = 50; // join requests one room can hold
const AI_MENTION = /(^|\s)@ai\b/i;

let io;

// Everyone who is inside a room: socket id -> { name, roomId, owner, isCreator }
const users = new Map();

// People waiting for the creator: socket id -> { name, roomId, owner, isCreator: false }.
// They are not in the room yet, so they receive nothing from it.
const waiting = new Map();

export function countOnline() {
  return users.size;
}

// Never trust the browser: anything that is not a string becomes empty
function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

// Turns the browser's secret key into an owner id. We save only this hash, so
// someone who can read the database still cannot act as another user.
function getOwner(key) {
  const secret = typeof key === "string" && key.length >= 20 ? key : randomUUID();
  return "owner:" + hashKey(secret);
}

// Everyone in one room
function toRoom(roomId) {
  return io.to(`room:${roomId}`);
}

// One person's tabs in one room. It includes the room, because the same person
// can be in two rooms, and messages must never cross over.
function ownerChannel(roomId, owner) {
  return `${roomId}|${owner}`;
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

// Sends a saved message to its room. Only its owner is told that they may delete it.
function sendSaved(doc, send) {
  const channel = ownerChannel(doc.room, doc.owner);
  send(io.to(channel), toChatMessage(doc, doc.owner));
  send(toRoom(doc.room).except(channel), toChatMessage(doc));
}

function sendSystemMessage(roomId, text) {
  toRoom(roomId).emit("message", {
    id: randomUUID(),
    type: "system",
    text,
    time: Date.now(),
  });
}

// Tell a room who is online in it right now
function sendOnlineList(roomId) {
  const list = [...users]
    .filter(([, user]) => user.roomId === roomId)
    .map(([id, user]) => ({ id, name: user.name, isCreator: user.isCreator }));
  toRoom(roomId).emit("online", list);
}

function getWaiting(roomId) {
  return [...waiting].filter(([, person]) => person.roomId === roomId);
}

// Tell the creator who wants to come in
function sendRequests(roomId) {
  const list = getWaiting(roomId).map(([id, person]) => ({ id, name: person.name }));
  io.to(`creator:${roomId}`).emit("requests", list);
}

// Puts someone in the room. `tell` lets their browser know before anything else arrives.
async function enterRoom(socket, user, tell) {
  const { roomId, owner, name, isCreator } = user;
  users.set(socket.id, user);
  // Enter the room before reading history, so no message is missed in between
  socket.join([`room:${roomId}`, ownerChannel(roomId, owner)]);
  if (isCreator) socket.join(`creator:${roomId}`);
  tell();
  sendSystemMessage(roomId, `${name} joined`);
  sendOnlineList(roomId);
  if (isCreator) sendRequests(roomId);

  try {
    const docs = await getRecentMessages(roomId, HISTORY_LIMIT);
    // They may have been removed while we were reading
    if (users.has(socket.id)) {
      socket.emit("history", docs.map((doc) => toChatMessage(doc, owner)));
    }
  } catch (err) {
    console.error("Could not load history:", err.message);
    socket.emit("notice", "Could not load old messages.");
  }
}

// Lets waiting people in. One person may be waiting in more than one tab.
async function admit(roomId, isChosen) {
  const chosen = getWaiting(roomId).filter(([, person]) => isChosen(person));
  for (const [id] of chosen) waiting.delete(id);
  sendRequests(roomId);
  await Promise.all(
    chosen.map(([id, person]) => {
      const socket = io.sockets.sockets.get(id);
      return socket && enterRoom(socket, person, () => socket.emit("admitted"));
    })
  );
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

// Streams the AI's answer to the room, then saves it as a normal message
async function answerInRoom(question, checkAiLimit) {
  const roomId = question.room;
  const id = randomUUID(); // names this answer until it is saved
  let started = false;

  try {
    const text = await useAi(checkAiLimit, async (usage) => {
      started = true;
      toRoom(roomId).emit("ai-start", { id });
      return answerQuestion({
        question,
        recent: await getRecentMessages(roomId, AI_CONTEXT_MESSAGES),
        usage,
        onText: (delta) => toRoom(roomId).emit("ai-text", { id, delta }),
        onSearch: () => toRoom(roomId).emit("ai-search", { id }),
      });
    });
    // The creator may have deleted the room while the AI was writing
    if (!(await findRoom(roomId))) throw new AiError("This room was deleted.");

    const doc = await Message.create({
      room: roomId,
      name: "AI",
      text: text.slice(0, MAX_AI_TEXT),
      fromAi: true,
      owner: question.owner, // the person who asked may delete the answer
    });
    sendSaved(doc, (to, message) => to.emit("ai-end", { id, message }));
  } catch (err) {
    if (started) toRoom(roomId).emit("ai-end", { id });
    throw err;
  }
}

// Returns the problem with entering this room, or "" if the person may come in
async function checkPassword(room, password, wrongPasswords) {
  if (!room.passwordHash) return "";
  if (typeof password !== "string" || !password) return "This room needs a password.";

  const wait = wrongPasswords.wait();
  if (wait) return `Too many wrong passwords. Try again in ${Math.ceil(wait / 60)} min.`;

  // Count the try before the slow check, so many tries at once are counted too
  wrongPasswords.use();
  if (!(await isPasswordRight(room, password))) return "Wrong password.";
  wrongPasswords.undo();
  return "";
}

function handleConnection(socket) {
  const {
    checkMessageLimit, checkDeleteLimit, checkAiLimit, checkCreatorLimit,
    checkRequestLimit, wrongPasswords,
  } = trackConnection(socket);
  const owner = getOwner(socket.handshake.auth.key);
  let joining = false;
  let lastTyping = 0;

  // Listens for an event that answers with `reply({ ok })` or `reply({ error })`.
  // `work` gets the user, who must be inside a room.
  function onRequest(event, failText, work) {
    socket.on(event, async (...args) => {
      const ack = args.at(-1);
      const reply = typeof ack === "function" ? ack : () => {};
      const user = users.get(socket.id);
      if (!user) return reply({ error: "Join the chat first." });
      try {
        await work(user, reply, args[0]);
      } catch (err) {
        console.error(`${event} failed:`, err.message);
        reply({ error: failText });
      }
    });
  }

  // The same, but only for the person who created the room
  function onCreatorRequest(event, failText, work) {
    onRequest(event, failText, async (user, reply, data) => {
      if (!user.isCreator) return reply({ error: "Only the room's creator can do this." });
      const wait = checkCreatorLimit();
      if (wait) return reply({ error: `Too many tries. Try again in ${wait}s.` });
      await work(user, reply, data);
    });
  }

  socket.on("join", async (data, ack) => {
    if (typeof ack !== "function" || joining) return;
    if (users.has(socket.id) || waiting.has(socket.id)) return;
    const name = clean(data?.name).slice(0, MAX_NAME);
    if (!name) return ack({ error: "Enter your name." });

    joining = true;
    try {
      const room = await findRoom(data.roomId);
      if (!room) return ack({ error: "This room does not exist." });

      const isCreator =
        typeof data.creatorKey === "string" &&
        Boolean(room.creatorHash) &&
        hashKey(data.creatorKey) === room.creatorHash;
      const problem = isCreator
        ? ""
        : await checkPassword(room, data.password, wrongPasswords);
      if (problem) return ack({ error: problem });
      if (!socket.connected) return; // left while we were checking

      const user = { name, roomId: room._id, owner, isCreator };
      if (room.approval && !isCreator && !room.members?.includes(owner)) {
        const wait = checkRequestLimit();
        if (wait) return ack({ error: `Too many requests. Try again in ${Math.ceil(wait / 60)} min.` });
        if (getWaiting(room._id).length >= MAX_WAITING) {
          return ack({ error: "Too many people are waiting. Try again later." });
        }
        waiting.set(socket.id, user);
        ack({ waiting: true });
        return sendRequests(room._id);
      }
      await enterRoom(socket, user, () =>
        ack({ ok: true, isCreator, approval: Boolean(room.approval) })
      );
    } catch (err) {
      console.error("Join failed:", err.message);
      ack({ error: "Could not join. Please try again." });
    } finally {
      joining = false;
    }
  });

  // Show "Rahul is typing" to everyone in the room except Rahul
  socket.on("typing", () => {
    const user = users.get(socket.id);
    const now = Date.now();
    if (!user || now - lastTyping < TYPING_GAP_MS) return;

    lastTyping = now;
    socket.to(`room:${user.roomId}`).emit("typing", { id: socket.id, name: user.name });
  });

  onRequest("message", "Message could not be saved. Please try again.", async (user, reply, rawText) => {
    const text = clean(rawText);
    if (!text) return reply({ error: "Message cannot be empty." });
    if (text.length > MAX_TEXT) {
      return reply({
        error: `Message is too long: ${text.length} characters (max ${MAX_TEXT}).`,
      });
    }
    const wait = checkMessageLimit();
    if (wait) return reply({ error: `Too many messages. Try again in ${wait}s.` });

    // Save first, then send to the room
    const doc = await Message.create({ room: user.roomId, name: user.name, text, owner });
    sendSaved(doc, (to, message) => to.emit("message", { ...message, senderId: socket.id }));
    reply({ ok: true });

    if (AI_MENTION.test(text)) {
      try {
        await answerInRoom(doc, checkAiLimit);
      } catch (err) {
        socket.emit("notice", explainAiError(err));
      }
    }
  });

  // People can delete their own messages, and the creator can delete any in the room
  onRequest("delete", "Message could not be deleted. Please try again.", async (user, reply, id) => {
    if (typeof id !== "string" || !mongoose.isValidObjectId(id)) {
      return reply({ error: "Message not found." });
    }
    const wait = checkDeleteLimit();
    if (wait) return reply({ error: `Too many deletes. Try again in ${wait}s.` });

    const doc = await Message.findOneAndDelete({
      _id: id,
      ...inRoom(user.roomId),
      ...(!user.isCreator && { owner }),
    });
    if (!doc) return reply({ error: "You can only delete your own messages." });
    toRoom(user.roomId).emit("deleted", { id });
    reply({ ok: true });
  });

  // "Catch me up": only the user who asked gets the summary
  onRequest("summary", "The summary did not work. Please try again.", async (user, reply) => {
    try {
      const recent = await getRecentMessages(user.roomId, SUMMARY_MESSAGES);
      if (recent.length < MIN_SUMMARY_MESSAGES) {
        return reply({ error: "There are too few messages to summarise yet." });
      }
      const text = await useAi(checkAiLimit, (usage) => summarise({ recent, usage }));
      reply({ text, count: recent.length });
    } catch (err) {
      reply({ error: explainAiError(err) });
    }
  });

  onCreatorRequest("clear", "Messages could not be deleted. Please try again.", async (user, reply) => {
    await Message.deleteMany(inRoom(user.roomId));
    toRoom(user.roomId).emit("cleared");
    reply({ ok: true });
  });

  // People already inside stay. The new password is for everyone who joins later.
  onCreatorRequest("set-password", "Password could not be changed. Please try again.", async (user, reply, password) => {
    if (typeof password !== "string") return reply({ error: "Enter a password." });
    const problem = checkPasswordRules(password);
    if (problem) return reply({ error: problem });
    await setPassword(user.roomId, password);
    reply({ ok: true });
  });

  onCreatorRequest("allow", "That did not work. Please try again.", async (user, reply, id) => {
    const person = waiting.get(id);
    if (person?.roomId !== user.roomId) return reply({ error: "This person is no longer waiting." });
    await addMembers(user.roomId, [person.owner]);
    reply({ ok: true });
    await admit(user.roomId, (other) => other.owner === person.owner);
  });

  onCreatorRequest("deny", "That did not work. Please try again.", async (user, reply, id) => {
    if (waiting.get(id)?.roomId !== user.roomId) {
      return reply({ error: "This person is no longer waiting." });
    }
    waiting.delete(id);
    io.to(id).emit("denied");
    reply({ ok: true });
    sendRequests(user.roomId);
  });

  onCreatorRequest("set-approval", "That did not work. Please try again.", async (user, reply, on) => {
    if (typeof on !== "boolean") return reply({ error: "Choose on or off." });
    if (on) {
      // People who are inside now should not have to ask later
      const inside = [...users.values()].filter((other) => other.roomId === user.roomId);
      await addMembers(user.roomId, inside.map((other) => other.owner));
    }
    await setApproval(user.roomId, on);
    reply({ ok: true });
    if (!on) await admit(user.roomId, () => true);
  });

  onCreatorRequest("remove-person", "That did not work. Please try again.", async (user, reply, id) => {
    const { roomId } = user;
    const person = users.get(id);
    if (person?.roomId !== roomId) return reply({ error: "This person has already left." });
    if (person.isCreator) return reply({ error: "The creator cannot be removed." });

    await removeMember(roomId, person.owner); // first, so they cannot come straight back
    for (const [otherId, other] of users) {
      if (other.roomId !== roomId || other.owner !== person.owner || other.isCreator) continue;
      users.delete(otherId);
      io.to(otherId).emit("removed");
      io.in(otherId).disconnectSockets();
    }
    reply({ ok: true });
    sendSystemMessage(roomId, `${person.name} was removed`);
    sendOnlineList(roomId);
  });

  onCreatorRequest("delete-room", "Room could not be deleted. Please try again.", async (user, reply) => {
    const { roomId } = user;
    await deleteRoom(roomId); // first, so nobody new can come in
    await Message.deleteMany(inRoom(roomId));
    reply({ ok: true });
    for (const [id, other] of users) if (other.roomId === roomId) users.delete(id);
    toRoom(roomId).emit("room-deleted");
    io.in(`room:${roomId}`).disconnectSockets();
    for (const [id] of getWaiting(roomId)) {
      waiting.delete(id);
      io.to(id).emit("room-deleted");
      io.in(id).disconnectSockets();
    }
  });

  socket.on("disconnect", () => {
    const person = waiting.get(socket.id);
    if (person) {
      waiting.delete(socket.id);
      sendRequests(person.roomId);
    }

    const user = users.get(socket.id);
    if (!user) return;

    users.delete(socket.id);
    sendSystemMessage(user.roomId, `${user.name} left`);
    sendOnlineList(user.roomId);
  });
}

export function startChat(server) {
  io = server;
  io.on("connection", handleConnection);
}
