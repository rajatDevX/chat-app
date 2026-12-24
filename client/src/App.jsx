import { useState } from "react";
import JoinForm from "./JoinForm.jsx";
import ChatRoom from "./ChatRoom.jsx";

export default function App() {
  const [name, setName] = useState("");

  return name ? <ChatRoom name={name} /> : <JoinForm onJoin={setName} />;
}
