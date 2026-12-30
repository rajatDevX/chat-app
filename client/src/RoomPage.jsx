import { useEffect, useState } from "react";
import { getRoom } from "./api.js";
import ChatRoom from "./ChatRoom.jsx";
import JoinForm from "./JoinForm.jsx";
import { getCreatorKey } from "./keys.js";

// Loads one room, then shows the join form or the chat
export default function RoomPage({ roomId, startName }) {
  const [room, setRoom] = useState(null); // { id, name, hasPassword }
  const [problem, setProblem] = useState(""); // the room cannot be opened
  const [me, setMe] = useState(startName ? { name: startName } : null);
  const [lastName, setLastName] = useState(startName);
  const [asGuest, setAsGuest] = useState(false); // the creator tries the room as a guest
  const [joinError, setJoinError] = useState("");

  function loadRoom() {
    getRoom(roomId).then(setRoom, (err) => setProblem(err.message));
  }
  useEffect(loadRoom, [roomId]);

  function handleJoin(details) {
    setJoinError("");
    setLastName(details.name);
    setMe(details);
  }

  // Back to the form. Load the room again: it may have a new password.
  function handleReject(message) {
    setMe(null);
    setJoinError(message);
    loadRoom();
  }

  const creatorKey = getCreatorKey(roomId);

  if (problem) {
    return (
      <div className="join-page">
        <div className="join">
          <h1>Room not available</h1>
          <p>{problem}</p>
          <a href="/">Create a new room</a>
        </div>
      </div>
    );
  }
  if (!room) return <div className="join-page" role="status">Opening the room…</div>;

  if (me) {
    return (
      <ChatRoom
        room={room}
        name={me.name}
        password={me.password}
        creatorKey={asGuest ? undefined : creatorKey}
        onReject={handleReject}
        onDeleted={() => setProblem("The creator deleted this room.")}
      />
    );
  }
  return (
    <JoinForm
      room={room}
      isCreator={Boolean(creatorKey)}
      asGuest={asGuest}
      onSwitch={() => setAsGuest(!asGuest)}
      startName={lastName}
      error={joinError}
      onJoin={handleJoin}
    />
  );
}
