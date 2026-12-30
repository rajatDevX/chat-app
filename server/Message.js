import mongoose from "mongoose";
import { PUBLIC_ID } from "./Room.js";

export const MAX_NAME = 20;
export const MAX_TEXT = 500;
export const MAX_AI_TEXT = 4000; // AI answers may be longer than user messages

// Messages saved before rooms existed have no room. They belong to the public one.
export function inRoom(roomId) {
  if (!roomId) throw new Error("roomId is missing");
  return { room: roomId === PUBLIC_ID ? { $in: [PUBLIC_ID, null] } : roomId };
}

const messageSchema = new mongoose.Schema(
  {
    room: { type: String, default: PUBLIC_ID },
    name: { type: String, required: true, trim: true, maxlength: MAX_NAME },
    text: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator(text) {
          return text.length <= (this.fromAi ? MAX_AI_TEXT : MAX_TEXT);
        },
        message: "Message is too long",
      },
    },
    fromAi: { type: Boolean, default: false },
    owner: String, // who may delete it; never sent to browsers
  },
  // Mongoose fills in createdAt by itself
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Makes "newest messages of one room" fast
messageSchema.index({ room: 1, _id: -1 });

export const Message = mongoose.model("Message", messageSchema);

// The newest messages of one room, returned oldest first
export async function getRecentMessages(roomId, limit) {
  const docs = await Message.find(inRoom(roomId)).sort({ _id: -1 }).limit(limit).lean();
  return docs.reverse();
}
