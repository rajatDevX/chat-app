import mongoose from "mongoose";

const DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT) || 50;

// One document per day. It lives in MongoDB, so a restart does not reset the limit.
const aiUsageSchema = new mongoose.Schema({
  _id: String, // the day in UTC, like "2026-12-29"
  requests: { type: Number, default: 0 },
  inputTokens: { type: Number, default: 0 },
  outputTokens: { type: Number, default: 0 },
});

const AiUsage = mongoose.model("AiUsage", aiUsageSchema);

// Takes one of today's AI requests. Returns the day, or null if none are left.
export async function reserveRequest() {
  const day = new Date().toISOString().slice(0, 10);
  await AiUsage.updateOne({ _id: day }, { $setOnInsert: { requests: 0 } }, { upsert: true });

  // Check and add in one step, so two users cannot take the last request together
  const reserved = await AiUsage.findOneAndUpdate(
    { _id: day, requests: { $lt: DAILY_LIMIT } },
    { $inc: { requests: 1 } }
  );
  return reserved ? day : null;
}

// Saves the tokens used. A request that failed before using any is given back.
export async function finishRequest(day, usage) {
  const failedForFree = usage.inputTokens === 0 && usage.outputTokens === 0;
  await AiUsage.updateOne(
    { _id: day },
    {
      $inc: {
        requests: failedForFree ? -1 : 0,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
      },
    }
  );
}
