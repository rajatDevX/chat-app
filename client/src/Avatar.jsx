// All dark enough for white text to stay readable
const COLORS = [
  "#b3402e", "#8a4b08", "#4f6b12", "#0b7056",
  "#0a6a8a", "#3f56c4", "#7a3fb0", "#a8326f",
];

// The same name always gets the same colour
function colorFor(name) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
}

// "Rahul Jain" -> "RJ", "Rahul" -> "R"
function initials(name) {
  const words = name.trim().split(/\s+/);
  const first = [...words[0]][0] ?? "?";
  const last = words.length > 1 ? [...words.at(-1)][0] : "";
  return (first + last).toUpperCase();
}

export default function Avatar({ name, ai }) {
  if (ai) return <span className="avatar ai-avatar" aria-hidden="true">AI</span>;

  return (
    <span className="avatar" style={{ background: colorFor(name) }} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
