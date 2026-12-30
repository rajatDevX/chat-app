function typingText(names) {
  if (names.length === 1) return `${names[0]} is typing`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing`;
  return "Several people are typing";
}

// Always takes up one line, so the chat does not jump when it appears
export default function TypingLine({ names }) {
  return (
    <p className="typing">
      {names.length > 0 && (
        <>
          <span className="dots" aria-hidden="true"><i /><i /><i /></span>
          {typingText(names)}
        </>
      )}
    </p>
  );
}
