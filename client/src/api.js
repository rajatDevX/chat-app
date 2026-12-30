// Sends a normal HTTP request to our server. Throws an Error with a message we can show.
async function request(path, options) {
  let response, data;
  try {
    response = await fetch("/api" + path, options);
    data = await response.json();
  } catch {
    throw new Error("Could not reach the server. Please try again.");
  }
  if (!response.ok) throw new Error(data.error);
  return data;
}

export function createRoom(name, password, approval) {
  return request("/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, password, approval }),
  });
}

export function getRoom(id) {
  return request(`/rooms/${id}`);
}
