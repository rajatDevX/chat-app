import { useState } from "react";
import { socket } from "./socket.js";

// "Catch me up": a private AI summary of the latest messages
export default function Summary({ connected }) {
  const [summary, setSummary] = useState(null); // { text, count }
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function handleClick() {
    if (summary) return setSummary(null); // the button closes an open summary

    setLoading(true);
    setError("");
    socket.timeout(130_000).emit("summary", (timedOut, reply) => {
      setLoading(false);
      if (timedOut) setError("The summary took too long. Please try again.");
      else if (reply.error) setError(reply.error);
      else setSummary(reply);
    });
  }

  let info = "Just got here? See what you missed.";
  if (loading) info = "Reading the chat…";
  else if (error) info = error;
  else if (summary) info = `Summary of the last ${summary.count} messages. Only you can see this.`;

  return (
    <section className="summary" aria-label="Chat summary">
      <div className="summary-bar">
        <p role="status">{info}</p>
        <button type="button" onClick={handleClick} disabled={!connected || loading}>
          {summary ? "Close" : "Catch me up"}
        </button>
      </div>
      {summary && <div className="summary-text">{summary.text}</div>}
    </section>
  );
}
