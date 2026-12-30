import { useState } from "react";
import { createRoom } from "./api.js";
import { saveCreatorKey } from "./keys.js";

export default function Home({ onCreated }) {
  const [name, setName] = useState("");
  const [roomName, setRoomName] = useState("");
  const [password, setPassword] = useState("");
  const [approval, setApproval] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setCreating(true);
    setError("");
    try {
      const { id, creatorKey } = await createRoom(roomName, password, approval);
      if (!saveCreatorKey(id, creatorKey)) {
        throw new Error("Your browser blocks saved data, so it cannot remember that the room is yours.");
      }
      onCreated(id, name.trim());
    } catch (err) {
      setError(err.message);
      setCreating(false);
    }
  }

  return (
    <div className="join-page">
      <form className="join" onSubmit={handleSubmit}>
        <h1>Start a room. Share the link.</h1>
        <p>You decide who comes in, even if someone forwards your link.</p>

        <label htmlFor="name">Your name</label>
        <input
          id="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={20}
          autoComplete="off"
          autoFocus
        />
        <label htmlFor="room-name">Room name</label>
        <input
          id="room-name"
          value={roomName}
          onChange={(e) => setRoomName(e.target.value)}
          maxLength={40}
          autoComplete="off"
        />
        <label htmlFor="password">Password <span>(optional, at least 4 characters)</span></label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          maxLength={100}
          autoComplete="new-password"
        />
        <label className="check">
          <input
            type="checkbox"
            checked={approval}
            onChange={(e) => setApproval(e.target.checked)}
          />
          Ask me first when someone new wants to join
        </label>
        {error && <p className="join-error" role="alert">{error}</p>}
        <button disabled={!name.trim() || !roomName.trim() || creating}>
          {creating ? "Creating…" : "Create room"}
        </button>
        <p className="join-or">Just looking? <a href="/room/public">Try the public room</a></p>
        <small>
          You stay the room's creator only in this browser. Clearing its data
          removes your creator controls.
        </small>
      </form>
    </div>
  );
}
