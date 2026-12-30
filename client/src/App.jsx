import { useEffect, useState } from "react";
import Home from "./Home.jsx";
import RoomPage from "./RoomPage.jsx";

// The page depends on the address: "/" is home, "/room/abc" is one room
export default function App() {
  const [path, setPath] = useState(window.location.pathname);
  const [creatorName, setCreatorName] = useState(""); // skips the join form after creating

  // The browser's back and forward buttons
  useEffect(() => {
    function handleBack() {
      setCreatorName("");
      setPath(window.location.pathname);
    }
    window.addEventListener("popstate", handleBack);
    return () => window.removeEventListener("popstate", handleBack);
  }, []);

  function handleCreated(roomId, name) {
    window.history.pushState(null, "", `/room/${roomId}`);
    setCreatorName(name);
    setPath(`/room/${roomId}`);
  }

  const roomId = path.match(/^\/room\/([^/]+)\/?$/)?.[1];
  if (!roomId) return <Home onCreated={handleCreated} />;
  return <RoomPage key={roomId} roomId={roomId} startName={creatorName} />;
}
