import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import mongoose from "mongoose";

export const MAX_ROOM_NAME = 40;
export const MIN_PASSWORD = 4;
export const MAX_PASSWORD = 100;
export const PUBLIC_ID = "public";
const MAX_MEMBERS = 500;

const PUBLIC_ROOM = { _id: PUBLIC_ID, name: "Public room" };
const ROOM_ID = /^[\w-]{12}$/;
const slowHash = promisify(scrypt);

const roomSchema = new mongoose.Schema(
  {
    _id: String, // the secret part of the link
    name: { type: String, required: true, maxlength: MAX_ROOM_NAME },
    passwordHash: String, // empty if the room has no password
    creatorHash: { type: String, required: true },
    approval: Boolean, // true: the creator lets each new person in
    members: [String], // owner ids of the people already let in
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

const Room = mongoose.model("Room", roomSchema);

export function hashKey(key) {
  return createHash("sha256").update(key).digest("hex");
}

// Passwords are easy to guess, so they get a slow hash with a random salt
async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await slowHash(password, salt, 32)).toString("hex")}`;
}

export async function isPasswordRight(room, password) {
  const [salt, saved] = room.passwordHash.split(":");
  return timingSafeEqual(await slowHash(password, salt, 32), Buffer.from(saved, "hex"));
}

// Returns the problem with a password, or "" if it is fine. Empty means no password.
export function checkPasswordRules(password) {
  if (!password || (password.length >= MIN_PASSWORD && password.length <= MAX_PASSWORD)) return "";
  return `Password must be ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.`;
}

export async function findRoom(id) {
  if (id === PUBLIC_ID) return PUBLIC_ROOM;
  if (typeof id !== "string" || !ROOM_ID.test(id)) return null;
  return Room.findById(id).lean();
}

// The creator's browser keeps `creatorKey`. We save only its hash.
export async function createRoom(name, password, approval) {
  const id = randomBytes(9).toString("base64url");
  const creatorKey = randomBytes(24).toString("base64url");
  await Room.create({
    _id: id,
    name,
    passwordHash: password ? await hashPassword(password) : undefined,
    creatorHash: hashKey(creatorKey),
    approval,
  });
  return { id, creatorKey };
}

export async function setPassword(id, password) {
  await Room.updateOne(
    { _id: id },
    password
      ? { $set: { passwordHash: await hashPassword(password) } }
      : { $unset: { passwordHash: "" } }
  );
}

// Remembers people, so they do not have to ask again
export async function addMembers(id, owners) {
  const result = await Room.updateOne(
    { _id: id, [`members.${MAX_MEMBERS - 1}`]: { $exists: false } },
    { $addToSet: { members: { $each: owners } } }
  );
  if (result.matchedCount === 0) throw new Error("Room is gone or has too many members");
}

export async function removeMember(id, owner) {
  await Room.updateOne({ _id: id }, { $pull: { members: owner } });
}

export async function setApproval(id, approval) {
  await Room.updateOne({ _id: id }, { $set: { approval } });
}

export async function deleteRoom(id) {
  await Room.deleteOne({ _id: id });
}
