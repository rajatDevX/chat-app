import { useRef, useState } from "react";
import { socket } from "./socket.js";

const TYPING_EVERY_MS = 2000;

export default function Composer({ connected, onError }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const lastTypingRef = useRef(0);

  function handleChange(e) {
    setText(e.target.value);

    // Tell others we are typing, but not on every single key press
    const now = Date.now();
    if (connected && e.target.value.trim() && now - lastTypingRef.current > TYPING_EVERY_MS) {
      lastTypingRef.current = now;
      socket.emit("typing");
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!text.trim() || !connected || sending) return;

    setSending(true);
    onError("");
    // Clear the box only after the server confirms the message was saved
    socket.timeout(8000).emit("message", text, (timedOut, reply) => {
      setSending(false);
      if (timedOut) {
        onError("No reply from the server. Check the chat before sending again.");
      } else if (reply.error) {
        onError(reply.error);
      } else {
        setText("");
        lastTypingRef.current = 0;
      }
    });
  }

  return (
    <form className="composer" onSubmit={handleSubmit}>
      <input
        value={text}
        onChange={handleChange}
        placeholder="Type a message, or ask @ai"
        aria-label="Message"
        readOnly={sending}
        autoComplete="off"
        autoFocus
      />
      <button disabled={!text.trim() || !connected || sending}>Send</button>
    </form>
  );
}
