import { useEffect, useRef, useState } from "react";
import { socket } from "./socket.js";

export default function ChatRoom({ name }) {
  const [messages, setMessages] = useState([]);
  const [online, setOnline] = useState(0);
  const [connected, setConnected] = useState(false);
  const [text, setText] = useState("");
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

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("message", handleMessage);
    socket.on("online", setOnline);
    socket.connect();

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("message", handleMessage);
      socket.off("online", setOnline);
      socket.disconnect();
    };
  }, [name]);

  // Keep the newest message in view
  useEffect(() => {
    bottomRef.current?.scrollIntoView();
  }, [messages]);

  function handleSubmit(e) {
    e.preventDefault();
    if (!text.trim() || !connected) return;
    socket.emit("message", text);
    setText("");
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

      <form className="composer" onSubmit={handleSubmit}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a message"
          aria-label="Message"
          maxLength={500}
          autoComplete="off"
          autoFocus
        />
        <button disabled={!text.trim() || !connected}>Send</button>
      </form>
    </main>
  );
}
