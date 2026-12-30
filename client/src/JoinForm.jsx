import { useState } from "react";
import Avatar from "./Avatar.jsx";

export default function JoinForm({ room, isCreator, asGuest, onSwitch, startName, error, onJoin }) {
  const [value, setValue] = useState(startName);
  const [password, setPassword] = useState("");
  const name = value.trim();
  const needsPassword = room.hasPassword && (!isCreator || asGuest);
  const askPasswordOnly = needsPassword && Boolean(startName); // e.g. after a wrong password
  const isPublic = room.id === "public";

  function handleSubmit(e) {
    e.preventDefault();
    onJoin({ name, password });
  }

  return (
    <div className="join-page">
      <form className="join" onSubmit={handleSubmit}>
        <h1>{isPublic ? "Come in, say hello." : room.name}</h1>
        <p>
          {isPublic
            ? "One public room. Pick a name and start talking."
            : room.approval && (!isCreator || asGuest)
              ? "Pick a name. The creator must let you in the first time."
              : "You have a link to this room. Pick a name to join."}
        </p>
        {isCreator && (
          <div className="creator-note">
            {asGuest
              ? "You are joining as a guest, like the people you invite."
              : `You created this room in this browser, so you join as its creator${room.hasPassword ? " without the password" : ""}.`}{" "}
            <button type="button" onClick={onSwitch}>
              {asGuest ? "Join as creator" : "Join as a guest"}
            </button>
          </div>
        )}
        <label htmlFor="name">Your name</label>
        <div className="name-row">
          <Avatar name={name || "?"} />
          <input
            id="name"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={20}
            autoComplete="off"
            autoFocus={!askPasswordOnly}
          />
        </div>
        {needsPassword && (
          <>
            <label htmlFor="password">Room password</label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              maxLength={100}
              autoComplete="off"
              autoFocus={askPasswordOnly}
            />
          </>
        )}
        {error && <p className="join-error" role="alert">{error}</p>}
        <button disabled={!name || (needsPassword && !password)}>Join the room</button>
        <small>
          {isPublic ? "Messages are public." : "Everyone in this room can read its messages."}{" "}
          When someone uses @ai or Catch me up, recent messages go to Google
          Gemini, and Google may use them to improve its products. Do not share
          private details.
        </small>
        <p className="join-or"><a href="/">Create your own room</a></p>
      </form>
    </div>
  );
}
