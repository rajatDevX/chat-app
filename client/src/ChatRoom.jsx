import { useEffect, useRef, useState } from "react";
import { socket } from "./socket.js";

// Combine saved and on-screen messages without duplicates, oldest first
function mergeMessages(history, current) {
  const byId = new Map([...history, ...current].map((m) => [m.id, m]));
  return [...byId.values()].sort((a, b) => a.time - b.time);
}

export default function ChatRoom({ name }) {
  const [messages, setMessages] = useState([]);
  const [online, setOnline] = useState(0);
  const [connected, setConnected] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef(null);

  useEffect(() => {
    // Runs on the first connection and on every reconnect
    function handleConnect() {
      setConnected(true);
      socket.emit("join", name);
    }
    function handleDisconnect() {
      setConnected(false);
    }
    function handleMessage(message) {
      const mine = message.senderId === socket.id;
      setMessages((old) => [...old, { ...message, mine }]);
    }

    function handleHistory(history) {
      setMessages((old) => mergeMessages(history, old));
    }

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("message", handleMessage);
    socket.on("history", handleHistory);
    socket.on("history-error", setError);
    socket.on("online", setOnline);
    socket.connect();

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("message", handleMessage);
      socket.off("history", handleHistory);
      socket.off("history-error", setError);
      socket.off("online", setOnline);
      socket.disconnect();
    };
  }, [name]);

  // Keep the newest message in view, also when the error line takes up space
  useEffect(() => {
    bottomRef.current?.scrollIntoView();
  }, [messages, error]);

  function handleSubmit(e) {
    e.preventDefault();
    if (!text.trim() || !connected || sending) return;

    setSending(true);
    setError("");
    // Clear the box only after the server confirms the message was saved
    socket.timeout(8000).emit("message", text, (timedOut, reply) => {
      setSending(false);
      if (timedOut) {
        setError("No reply from the server. Check the chat before sending again.");
      } else if (reply.error) {
        setError(reply.error);
      } else {
        setText("");
      }
    });
  }

  return (
    <main className="card chat">
      <header>
        <h1>Public room</h1>
        <span className="status">
          {connected ? `${online} online` : "Connecting…"}
        </span>
      </header>

      <ul className="messages" aria-live="polite">
        {messages.map((m) =>
          m.type === "system" ? (
            <li key={m.id} className="system">{m.text}</li>
          ) : (
            <li key={m.id} className={m.mine ? "message mine" : "message"}>
              <div className="meta">
                {m.mine ? "You" : m.name} ·{" "}
                {new Date(m.time).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </div>
              <div className="bubble">{m.text}</div>
            </li>
          )
        )}
        <li ref={bottomRef} aria-hidden="true" />
      </ul>

      {error && <p className="error" role="alert">{error}</p>}

      <form className="composer" onSubmit={handleSubmit}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a message"
          aria-label="Message"
          readOnly={sending}
          autoComplete="off"
          autoFocus
        />
        <button disabled={!text.trim() || !connected || sending}>Send</button>
      </form>
    </main>
  );
}
