import { useEffect, useRef } from "react";
import Avatar from "./Avatar.jsx";

const GROUP_GAP_MS = 5 * 60 * 1000;

function formatTime(time) {
  const date = new Date(time);
  const clock = { hour: "2-digit", minute: "2-digit" };
  const isToday = date.toDateString() === new Date().toDateString();
  return isToday
    ? date.toLocaleTimeString([], clock)
    : date.toLocaleString([], { day: "numeric", month: "short", ...clock });
}

// Messages sent one after another by the same person look like one group
function startsGroup(message, previous) {
  return (
    !previous ||
    previous.type === "system" ||
    previous.name !== message.name ||
    previous.mine !== message.mine ||
    previous.ai !== message.ai ||
    message.time - previous.time > GROUP_GAP_MS
  );
}

// An answer the AI is still writing
function AiDraft({ draft }) {
  const waiting = draft.searching ? "Searching old messages…" : "Thinking…";
  return (
    <li className="message ai first" aria-busy="true">
      <Avatar ai />
      <div className="message-body">
        <div className="meta"><strong>AI</strong></div>
        <div className="bubble">{draft.text || <em>{waiting}</em>}</div>
      </div>
    </li>
  );
}

export default function MessageList({ messages, drafts, isCreator, onDelete }) {
  const listRef = useRef(null);
  const atBottomRef = useRef(true);
  const lastIdRef = useRef(null);
  const sizeRef = useRef(""); // last known size of the list

  function currentSize() {
    return `${listRef.current.clientWidth}x${listRef.current.clientHeight}`;
  }

  function scrollToBottom() {
    listRef.current.scrollTop = listRef.current.scrollHeight;
    atBottomRef.current = true;
  }

  function handleScroll() {
    // A resize also causes a scroll event; that is not the user scrolling
    if (sizeRef.current !== currentSize()) return;
    const { scrollHeight, scrollTop, clientHeight } = listRef.current;
    atBottomRef.current = scrollHeight - scrollTop - clientHeight < 80;
  }

  // Follow new messages, unless the user has scrolled up to read old ones
  useEffect(() => {
    const last = messages.at(-1);
    const isNew = last?.id !== lastIdRef.current;
    lastIdRef.current = last?.id;
    if (atBottomRef.current || (isNew && last?.mine)) scrollToBottom();
  }, [messages, drafts]);

  // Stay at the bottom when the list changes size, e.g. a phone keyboard opens
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (!listRef.current) return; // the chat was just closed
      sizeRef.current = currentSize();
      if (atBottomRef.current) scrollToBottom();
    });
    observer.observe(listRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <ul className="messages" aria-live="polite" ref={listRef} onScroll={handleScroll}>
      {messages.length === 0 && (
        <li className="system">No messages yet. Say hello!</li>
      )}
      {messages.map((m, i) => {
        if (m.type === "system") {
          return <li key={m.id} className="system">{m.text}</li>;
        }
        const first = startsGroup(m, messages[i - 1]);
        return (
          <li
            key={m.id}
            className={`message${m.mine ? " mine" : ""}${m.ai ? " ai" : ""}${first ? " first" : ""}`}
          >
            {!m.mine && (first ? <Avatar name={m.name} ai={m.ai} /> : <span className="avatar-gap" />)}
            <div className="message-body">
              {first && (
                <div className="meta">
                  <strong>{m.mine ? "You" : m.name}</strong> {formatTime(m.time)}
                </div>
              )}
              <div className="bubble-row">
                <div className="bubble">{m.text}</div>
                {(m.canDelete || isCreator) && (
                  <button
                    type="button"
                    className="delete"
                    aria-label={`Delete message: ${m.text.slice(0, 40)}`}
                    onClick={() => onDelete(m.id)}
                  >
                    Delete
                  </button>
                )}
              </div>
            </div>
          </li>
        );
      })}
      {drafts.map((d) => <AiDraft key={d.id} draft={d} />)}
    </ul>
  );
}
