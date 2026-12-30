import { useState } from "react";
import Avatar from "./Avatar.jsx";

export default function JoinForm({ onJoin }) {
  const [value, setValue] = useState("");
  const name = value.trim();

  function handleSubmit(e) {
    e.preventDefault();
    if (name) onJoin(name);
  }

  return (
    <div className="join-page">
      <form className="join" onSubmit={handleSubmit}>
        <h1>Come in, say hello.</h1>
        <p>One public room. Pick a name and start talking.</p>
        <label htmlFor="name">Your name</label>
        <div className="name-row">
          <Avatar name={name || "?"} />
          <input
            id="name"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={20}
            autoComplete="off"
            autoFocus
          />
        </div>
        <button disabled={!name}>Join the room</button>
        <small>
          Messages are public. When someone uses @ai or Catch me up, recent
          messages go to Google Gemini, and Google may use them to improve its
          products. Do not share private details.
        </small>
      </form>
    </div>
  );
}
