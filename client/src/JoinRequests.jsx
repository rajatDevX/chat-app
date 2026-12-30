import Avatar from "./Avatar.jsx";

// Only the creator sees this: people who are waiting to come in
export default function JoinRequests({ requests, onAnswer }) {
  if (requests.length === 0) return null;
  return (
    <ul className="requests" aria-label="People waiting to join" aria-live="polite">
      {requests.map((person) => (
        <li key={person.id}>
          <Avatar name={person.name} />
          <span className="request-text"><strong>{person.name}</strong> wants to join</span>
          <button type="button" onClick={() => onAnswer("allow", person.id)}>Allow</button>
          <button type="button" className="quiet" onClick={() => onAnswer("deny", person.id)}>Deny</button>
        </li>
      ))}
    </ul>
  );
}
