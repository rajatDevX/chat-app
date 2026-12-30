import { inRoom, Message } from "./Message.js";
import { startOfDay, toIndiaTime } from "./time.js";

const MAX_RESULTS = 20;
const MAX_KEYWORDS = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

// Gemini reads this description to decide when and how to search
export const searchTool = {
  type: "function",
  name: "search_messages",
  description:
    "Search all saved messages in this chat room, including ones older than the recent messages you were given. " +
    "Use it when the answer may be in an older message. Every filter is optional, but give at least one. " +
    `Returns up to ${MAX_RESULTS} of the newest matches, oldest first.`,
  parameters: {
    type: "object",
    properties: {
      keywords: {
        type: "array",
        items: { type: "string" },
        description:
          "A message matches if it contains any of these. Include likely synonyms and both Hindi and English spellings, e.g. ['trip', 'yatra', 'ghumne'].",
      },
      sender: { type: "string", description: "Only messages from this person's name." },
      from_date: { type: "string", description: "First day to include, as YYYY-MM-DD in India time." },
      to_date: { type: "string", description: "Last day to include, as YYYY-MM-DD in India time." },
    },
  },
};

// Makes text safe to use inside a regular expression
function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanText(value) {
  return typeof value === "string" ? value.trim().slice(0, 50) : "";
}

// The input is written by the AI, so check it like any other outside input
export async function searchMessages(input, roomId, ignoreId) {
  const filter = {};

  const keywords = (Array.isArray(input?.keywords) ? input.keywords : [])
    .map(cleanText)
    .filter(Boolean)
    .slice(0, MAX_KEYWORDS);
  if (keywords.length > 0) {
    filter.text = { $regex: keywords.map(escapeRegex).join("|"), $options: "i" };
  }

  const sender = cleanText(input?.sender);
  if (sender) filter.name = { $regex: `^${escapeRegex(sender)}`, $options: "i" };

  for (const key of ["from_date", "to_date"]) {
    if (input?.[key] === undefined) continue;
    const day = startOfDay(input[key]);
    if (!day) throw new Error(`${key} must be a real date written as YYYY-MM-DD`);
    filter.createdAt ??= {};
    if (key === "from_date") filter.createdAt.$gte = day;
    else filter.createdAt.$lt = new Date(day.getTime() + DAY_MS);
  }

  if (Object.keys(filter).length === 0) throw new Error("Give at least one filter");
  filter._id = { $ne: ignoreId }; // the question itself is not an answer

  // The room comes from us, never from the AI, so it cannot read other rooms
  const docs = await Message.find({ ...filter, ...inRoom(roomId) })
    .sort({ _id: -1 })
    .limit(MAX_RESULTS)
    .maxTimeMS(3000)
    .lean();
  return docs.length > 0 ? toLines(docs.reverse()) : "No messages found.";
}

// One JSON object per line. JSON keeps a message from faking another sender's line.
export function toLines(docs) {
  return docs
    .map((doc) =>
      JSON.stringify({
        time: toIndiaTime(doc.createdAt),
        sender: doc.fromAi ? "AI assistant (you)" : doc.name,
        text: doc.text,
      })
    )
    .join("\n");
}
