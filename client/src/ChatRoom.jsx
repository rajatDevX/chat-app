import { useEffect, useState } from "react";
import { socket } from "./socket.js";
import { getUserKey } from "./keys.js";
import Composer from "./Composer.jsx";
import JoinRequests from "./JoinRequests.jsx";
import MessageList from "./MessageList.jsx";
import OnlineList from "./OnlineList.jsx";
import RoomSettings from "./RoomSettings.jsx";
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

// onReject(message): we were not let in. onClosed(message): we cannot stay in this room.
export default function ChatRoom({ room, name, password, creatorKey, onReject, onClosed }) {
  const [messages, setMessages] = useState([]);
  const [people, setPeople] = useState([]);
  const [typing, setTyping] = useState([]); // [{ id, name }]
  const [drafts, setDrafts] = useState([]); // AI answers still being written
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [showPeople, setShowPeople] = useState(false); // used on mobile only
  const [isCreator, setIsCreator] = useState(false);
  const [waiting, setWaiting] = useState(false); // the creator has not answered yet
  const [requests, setRequests] = useState([]); // people waiting; only for the creator
  const [approval, setApproval] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const typingTimers = new Map(); // socket id -> timer
    const deletedIds = new Set();
    let active = true; // false once this screen is closed

    function stopTyping(id) {
      clearTimeout(typingTimers.get(id));
      typingTimers.delete(id);
      setTyping((old) => old.filter((t) => t.id !== id));
    }

    // Runs on the first connection and on every reconnect
    function handleConnect() {
      setMessages((list) => list.map((m) => ({ ...m, old: true })));
      const details = { roomId: room.id, name, password, creatorKey };
      socket.timeout(15_000).emit("join", details, (timedOut, reply) => {
        if (!active) return;
        if (timedOut) return setError("No reply from the server. Please refresh the page.");
        if (reply.error) return onReject(reply.error);
        setError("");
        setWaiting(Boolean(reply.waiting));
        if (reply.waiting) return;
        setIsCreator(reply.isCreator);
        setApproval(reply.approval);
        setConnected(true);
      });
    }
    // The server refused us, for example because of too many open tabs
    function handleConnectError(err) {
      if (!socket.active) setError(err.message);
    }
    function handleDisconnect() {
      setConnected(false);
      setPeople([]);
      setRequests([]);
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
    function handleAdmitted() {
      setWaiting(false);
      setConnected(true);
    }
    function handleDenied() {
      onReject("The creator did not let you in.");
    }
    function handleRemoved() {
      onClosed("The creator removed you from this room.");
    }
    function handleRoomDeleted() {
      onClosed("The creator deleted this room.");
    }
    function handleCleared() {
      setMessages([]);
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
    socket.on("cleared", handleCleared);
    socket.on("room-deleted", handleRoomDeleted);
    socket.on("removed", handleRemoved);
    socket.on("admitted", handleAdmitted);
    socket.on("denied", handleDenied);
    socket.on("requests", setRequests);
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
      active = false;
      typingTimers.forEach(clearTimeout);
      socket.off("connect", handleConnect);
      socket.off("connect_error", handleConnectError);
      socket.off("disconnect", handleDisconnect);
      socket.off("message", handleMessage);
      socket.off("history", handleHistory);
      socket.off("deleted", handleDeleted);
      socket.off("cleared", handleCleared);
      socket.off("room-deleted", handleRoomDeleted);
      socket.off("removed", handleRemoved);
      socket.off("admitted", handleAdmitted);
      socket.off("denied", handleDenied);
      socket.off("requests", setRequests);
      socket.off("notice", setError);
      socket.off("ai-start", handleAiStart);
      socket.off("ai-text", handleAiText);
      socket.off("ai-search", handleAiSearch);
      socket.off("ai-end", handleAiEnd);
      socket.off("online", setPeople);
      socket.off("typing", handleTyping);
      socket.disconnect();
    };
  }, []); // the parent opens a new ChatRoom for another room or name

  // Sends a request that the server answers with { ok } or { error }
  function send(event, data) {
    setError("");
    socket.timeout(8000).emit(event, data, (timedOut, reply) => {
      if (timedOut) setError("No reply from the server. Please try again.");
      else if (reply.error) setError(reply.error);
    });
  }

  function handleDelete(id) {
    if (window.confirm("Delete this message for everyone?")) send("delete", id);
  }

  function handleRemove(person) {
    const after = approval
      ? "They must ask you again to come back."
      : "They can come back with the link, because Ask me first is off in Settings.";
    if (window.confirm(`Remove ${person.name}? ${after}`)) send("remove-person", person.id);
  }

  async function copyLink() {
    const link = window.location.origin + "/room/" + room.id;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this link:", link); // the browser blocked copying
    }
  }

  // Someone who left cannot still be typing
  const typingNames = typing
    .filter((t) => people.some((p) => p.id === t.id))
    .map((t) => t.name);
  const status = connected ? `${people.length} online` : "Connecting…";

  if (waiting) {
    return (
      <div className="join-page">
        <div className="join" role="status">
          <h1>Waiting for the creator</h1>
          <p>
            {name}, your request to join {room.name} was sent. Keep this page open.
            The chat opens as soon as the creator lets you in.
          </p>
          <a href="/">Cancel</a>
        </div>
      </div>
    );
  }

  return (
    <div className="layout">
      <aside className={showPeople ? "sidebar open" : "sidebar"} id="people">
        <h2>{status}</h2>
        <OnlineList
          people={people}
          myId={socket.id}
          canRemove={isCreator}
          onRemove={handleRemove}
        />
      </aside>

      <main className="chat">
        <header>
          <h1>{room.name}</h1>
          {room.id !== "public" && (
            <button type="button" className="quiet" onClick={copyLink}>
              {copied ? "Link copied" : "Copy link"}
            </button>
          )}
          {isCreator && (
            <button
              type="button"
              className="quiet"
              aria-expanded={showSettings}
              onClick={() => setShowSettings(!showSettings)}
            >
              Settings
            </button>
          )}
          <a className="quiet" href="/">Leave</a>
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

        <JoinRequests requests={requests} onAnswer={send} />
        {isCreator && showSettings && (
          <RoomSettings approval={approval} onApprovalChange={setApproval} />
        )}
        <Summary connected={connected} />
        <MessageList messages={messages} drafts={drafts} isCreator={isCreator} onDelete={handleDelete} />
        <TypingLine names={typingNames} />
        {error && <p className="error" role="alert">{error}</p>}
        <Composer connected={connected} onError={setError} />
      </main>
    </div>
  );
}
