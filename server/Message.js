import mongoose from "mongoose";

export const MAX_NAME = 20;
export const MAX_TEXT = 500;
export const MAX_AI_TEXT = 4000; // AI answers may be longer than user messages

const messageSchema = new mongoose.Schema(
  {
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

export const Message = mongoose.model("Message", messageSchema);

// The newest messages, returned oldest first
export async function getRecentMessages(limit) {
  const docs = await Message.find().sort({ _id: -1 }).limit(limit).lean();
  return docs.reverse();
}
