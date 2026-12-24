import mongoose from "mongoose";

export const MAX_NAME = 20;
export const MAX_TEXT = 500;

const messageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: MAX_NAME },
    text: { type: String, required: true, trim: true, maxlength: MAX_TEXT },
  },
  // Mongoose fills in createdAt by itself
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const Message = mongoose.model("Message", messageSchema);
