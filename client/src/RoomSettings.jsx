import { useState } from "react";
import { socket } from "./socket.js";

// Controls that only the room's creator sees. The server checks this too.
export default function RoomSettings() {
  const [password, setPassword] = useState("");
  const [info, setInfo] = useState("The password is for people who join from now on.");

  function send(event, data, doneText) {
    socket.timeout(8000).emit(event, data, (timedOut, reply) => {
      if (timedOut) return setInfo("No reply from the server. Please try again.");
      setInfo(reply.error ?? doneText);
      if (reply.ok) setPassword("");
    });
  }

  function handlePassword(e) {
    e.preventDefault();
    send("set-password", password, "New password saved. Tell it to the people you invite.");
  }
  function handleRemovePassword() {
    if (!window.confirm("Remove the password? Anyone with the link can then join.")) return;
    send("set-password", "", "Password removed.");
  }
  function handleClear() {
    if (!window.confirm("Delete all messages for everyone? This cannot be undone.")) return;
    send("clear", null, "All messages deleted.");
  }
  function handleDeleteRoom() {
    if (!window.confirm("Delete this room and all its messages? This cannot be undone.")) return;
    send("delete-room", null, "Room deleted.");
  }

  return (
    <section className="settings" aria-label="Room settings">
      <form className="settings-row" onSubmit={handlePassword}>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="New password"
          aria-label="New password"
          maxLength={100}
          autoComplete="new-password"
        />
        <button disabled={!password}>Save password</button>
        <button type="button" className="quiet" onClick={handleRemovePassword}>Remove password</button>
      </form>
      <p role="status">{info}</p>
      <div className="settings-row">
        <button type="button" className="quiet" onClick={handleClear}>Delete all messages</button>
        <button type="button" className="danger" onClick={handleDeleteRoom}>Delete room</button>
      </div>
    </section>
  );
}
