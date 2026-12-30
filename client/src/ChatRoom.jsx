import { useEffect, useState } from "react";
import { socket } from "./socket.js";
import { getUserKey } from "./userKey.js";
import Composer from "./Composer.jsx";
import MessageList from "./MessageList.jsx";
import OnlineList from "./OnlineList.jsx";
import Summary from "./Summary.jsx";
import TypingLine from "./TypingLine.jsx";

const TYPING_VISIBLE_MS = 3000;
const HISTORY_LIMIT = 50; // same as in server/index.js

// Combine saved and on-screen messages without duplicates, oldest first
function mergeMessages(history, current) {
  // `old` messages were here before a reconnect. If the history should contain
  // one but does not, it was deleted while we were offline.
  const historyStart = history.length < HISTORY_LIMIT ? 0 : history[0].time;
  const kept = current.filter(
    (m) => !m.old || m.type === "system" || m.time < historyStart
  );
  const byId = new Map([...kept, ...history].map((m) => [m.id, m]));
  return [...byId.values()].sort((a, b) => a.time - b.time);
}

export default function ChatRoom({ name }) {
  const [messages, setMessages] = useState([]);
  const [people, setPeople] = useState([]);
  const [typing, setTyping] = useState([]); // [{ id, name }]
  const [drafts, setDrafts] = useState([]); // AI answers still being written
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [showPeople, setShowPeople] = useState(false); // used on mobile only

  useEffect(() => {
    const typingTimers = new Map(); // socket id -> timer
    const deletedIds = new Set();

    function stopTyping(id) {
      clearTimeout(typingTimers.get(id));
      typingTimers.delete(id);
      setTyping((old) => old.filter((t) => t.id !== id));
    }

    // Runs on the first connection and on every reconnect
    function handleConnect() {
      setConnected(true);
      setMessages((list) => list.map((m) => ({ ...m, old: true })));
      socket.emit("join", name);
    }
    // The server refused us, for example because of too many open tabs
    function handleConnectError(err) {
      if (!socket.active) setError(err.message);
    }
    function handleDisconnect() {
      setConnected(false);
      setPeople([]);
      setDrafts([]);
    }
    function handleMessage(message) {
      // Skip it if the history already contained this message
      setMessages((old) =>
        old.some((m) => m.id === message.id) ? old : [...old, message]
      );
      if (message.senderId) stopTyping(message.senderId);
    }
    function handleHistory(history) {
      setMessages((current) =>
        mergeMessages(history.filter((m) => !deletedIds.has(m.id)), current)
      );
    }
    function handleDeleted({ id }) {
      deletedIds.add(id); // the history may still be on its way with this message
      setMessages((old) => old.filter((m) => m.id !== id));
    }
    function handleTyping(person) {
      clearTimeout(typingTimers.get(person.id));
      typingTimers.set(
        person.id,
        setTimeout(() => stopTyping(person.id), TYPING_VISIBLE_MS)
      );
      setTyping((old) => [...old.filter((t) => t.id !== person.id), person]);
    }

    function changeDraft(id, change) {
      setDrafts((old) => old.map((d) => (d.id === id ? { ...d, ...change(d) } : d)));
    }
    function handleAiStart({ id }) {
      setDrafts((old) => [...old, { id, text: "", searching: false }]);
    }
    function handleAiText({ id, delta }) {
      changeDraft(id, (d) => ({ text: d.text + delta }));
    }
    function handleAiSearch({ id }) {
      changeDraft(id, () => ({ text: "", searching: true }));
    }
    // The finished answer replaces the draft; there is no message if it failed
    function handleAiEnd({ id, message }) {
      setDrafts((old) => old.filter((d) => d.id !== id));
      if (message) handleMessage(message);
    }

    socket.on("connect", handleConnect);
    socket.on("connect_error", handleConnectError);
    socket.on("disconnect", handleDisconnect);
    socket.on("message", handleMessage);
    socket.on("history", handleHistory);
    socket.on("deleted", handleDeleted);
    socket.on("notice", setError);
    socket.on("ai-start", handleAiStart);
    socket.on("ai-text", handleAiText);
    socket.on("ai-search", handleAiSearch);
    socket.on("ai-end", handleAiEnd);
    socket.on("online", setPeople);
    socket.on("typing", handleTyping);
    socket.auth = { key: getUserKey(name) };
    socket.connect();

    return () => {
      typingTimers.forEach(clearTimeout);
      socket.off("connect", handleConnect);
      socket.off("connect_error", handleConnectError);
      socket.off("disconnect", handleDisconnect);
      socket.off("message", handleMessage);
      socket.off("history", handleHistory);
      socket.off("deleted", handleDeleted);
      socket.off("notice", setError);
      socket.off("ai-start", handleAiStart);
      socket.off("ai-text", handleAiText);
      socket.off("ai-search", handleAiSearch);
      socket.off("ai-end", handleAiEnd);
      socket.off("online", setPeople);
      socket.off("typing", handleTyping);
      socket.disconnect();
    };
  }, [name]);

  function handleDelete(id) {
    if (!window.confirm("Delete this message for everyone?")) return;
    setError("");
    socket.timeout(8000).emit("delete", id, (timedOut, reply) => {
      if (timedOut) setError("No reply from the server. Please try again.");
      else if (reply.error) setError(reply.error);
    });
  }

  // Someone who left cannot still be typing
  const typingNames = typing
    .filter((t) => people.some((p) => p.id === t.id))
    .map((t) => t.name);
  const status = connected ? `${people.length} online` : "Connecting…";

  return (
    <div className="layout">
      <aside className={showPeople ? "sidebar open" : "sidebar"} id="people">
        <h2>{status}</h2>
        <OnlineList people={people} myId={socket.id} />
      </aside>

      <main className="chat">
        <header>
          <h1>Public room</h1>
          <button
            type="button"
            className="people-toggle"
            aria-expanded={showPeople}
            aria-controls="people"
            onClick={() => setShowPeople(!showPeople)}
          >
            {status}
          </button>
        </header>

        <Summary connected={connected} />
        <MessageList messages={messages} drafts={drafts} onDelete={handleDelete} />
        <TypingLine names={typingNames} />
        {error && <p className="error" role="alert">{error}</p>}
        <Composer connected={connected} onError={setError} />
      </main>
    </div>
  );
}
