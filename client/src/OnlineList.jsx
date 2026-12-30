import Avatar from "./Avatar.jsx";

export default function OnlineList({ people, myId, canRemove, onRemove }) {
  return (
    <ul className="people">
      {people.map((p) => (
        <li key={p.id}>
          <Avatar name={p.name} />
          <span className="person-name">{p.name}</span>
          {p.id === myId && <span className="you-tag">you</span>}
          {p.isCreator && <span className="you-tag">creator</span>}
          {canRemove && !p.isCreator && (
            <button
              type="button"
              className="remove"
              aria-label={`Remove ${p.name}`}
              onClick={() => onRemove(p)}
            >
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
