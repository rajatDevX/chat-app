import Avatar from "./Avatar.jsx";

export default function OnlineList({ people, myId }) {
  return (
    <ul className="people">
      {people.map((p) => (
        <li key={p.id}>
          <Avatar name={p.name} />
          <span className="person-name">{p.name}</span>
          {p.id === myId && <span className="you-tag">you</span>}
        </li>
      ))}
    </ul>
  );
}
