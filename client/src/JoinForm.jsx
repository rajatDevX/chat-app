import { useState } from "react";

export default function JoinForm({ onJoin }) {
  const [value, setValue] = useState("");
  const name = value.trim();

  function handleSubmit(e) {
    e.preventDefault();
    if (name) onJoin(name);
  }

  return (
    <form className="card join" onSubmit={handleSubmit}>
      <h1>Join the chat</h1>
      <label htmlFor="name">Your name</label>
      <input
        id="name"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        maxLength={20}
        autoComplete="off"
        autoFocus
      />
      <button disabled={!name}>Join</button>
    </form>
  );
}
