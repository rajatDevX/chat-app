// There is no login, so this browser keeps one secret key for each name.
// The server uses it to know which messages are yours, even after a refresh.
export function getUserKey(name) {
  const item = `chat-key:${name}`;
  try {
    const saved = localStorage.getItem(item);
    if (saved) return saved;
    const key = crypto.randomUUID();
    localStorage.setItem(item, key);
    return key;
  } catch {
    return undefined; // storage is blocked: messages are yours until you refresh
  }
}

// Whoever creates a room gets a creator key. It proves, in this browser only,
// that the room is theirs.
export function saveCreatorKey(roomId, key) {
  try {
    localStorage.setItem(`room-creator:${roomId}`, key);
    return true;
  } catch {
    return false;
  }
}

export function getCreatorKey(roomId) {
  try {
    return localStorage.getItem(`room-creator:${roomId}`) ?? undefined;
  } catch {
    return undefined;
  }
}
