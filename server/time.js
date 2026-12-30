// India is always 5 hours 30 minutes ahead of UTC
const INDIA_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// Date -> "2026-12-29 10:05 IST, Tuesday"
export function toIndiaTime(date) {
  const india = new Date(date.getTime() + INDIA_OFFSET_MS);
  const weekday = india.toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" });
  return `${india.toISOString().slice(0, 16).replace("T", " ")} IST, ${weekday}`;
}

// "2026-12-29" -> the moment that day starts in India, or null if it is not a date
export function startOfDay(day) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T00:00:00+05:30`);
  return Number.isNaN(date.getTime()) ? null : date;
}
