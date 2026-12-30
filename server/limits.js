import { isIPv6 } from "node:net";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// Limits for one connection (one browser tab)
const TAB_MESSAGES = [5, 10_000]; // 5 messages in any 10 seconds
const TAB_AI = [3, MINUTE];
const TAB_DELETES = [10, 10_000];
const TAB_CREATOR = [30, 10_000]; // creator controls, e.g. letting many people in

// Limits for one IP address, so refreshing the page does not reset them.
// They are higher, because people on the same WiFi share one IP address.
const IP_CONNECTIONS = 10; // open at the same time
const IP_CONNECTS = [30, MINUTE]; // new connections
const IP_MESSAGES = [20, 10_000];
const IP_AI = [6, MINUTE];
const IP_AI_DAY = [20, DAY];
const IP_WRONG_PASSWORDS = [10, 10 * MINUTE];
const IP_JOIN_REQUESTS = [20, 10 * MINUTE];
const IP_NEW_ROOMS = [10, HOUR];
const IP_ROOM_LOOKUPS = [60, MINUTE];

// Allows `limit` uses in any `windowMs`
function createLimiter([limit, windowMs]) {
  let times = [];
  return {
    // 0 if allowed, else seconds to wait
    wait() {
      const now = Date.now();
      times = times.filter((time) => now - time < windowMs);
      return times.length < limit ? 0 : Math.ceil((windowMs - (now - times[0])) / 1000);
    },
    use: () => times.push(Date.now()),
    undo: () => times.pop(),
  };
}

// Joins several limiters into one check. A blocked try is not counted by any of them.
function checkAll(...limiters) {
  return () => {
    const wait = Math.max(...limiters.map((limiter) => limiter.wait()));
    if (!wait) limiters.forEach((limiter) => limiter.use());
    return wait;
  };
}

// On a host like Render, every visitor reaches us through a proxy. The proxy puts the
// real address in a header. Only set CLIENT_IP_HEADER if visitors cannot fake that header.
const IP_HEADER = process.env.CLIENT_IP_HEADER?.toLowerCase();
let warned = false;

function getIp({ headers, address }) {
  const fromProxy = IP_HEADER && headers[IP_HEADER];
  if (IP_HEADER && !fromProxy && !warned) {
    warned = true;
    console.warn(`Header ${IP_HEADER} is missing, so visitors may share one limit`);
  }
  const ip = (fromProxy || address).trim().replace(/^::ffff:/i, "");
  return isIPv6(ip) ? ipv6Network(ip) : ip;
}

// One home gets billions of IPv6 addresses, so count the first half (its network) as one
function ipv6Network(ip) {
  const [start, end] = ip.split("::");
  const left = start ? start.split(":") : [];
  const right = end ? end.split(":") : [];
  const zeros = end === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array(zeros).fill("0"), ...right];
  return groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":");
}

const visitors = new Map(); // ip -> its open connections and limiters

function getVisitor(ip) {
  if (!visitors.has(ip)) {
    visitors.set(ip, {
      open: 0,
      connects: createLimiter(IP_CONNECTS),
      messages: createLimiter(IP_MESSAGES),
      ai: createLimiter(IP_AI),
      aiDay: createLimiter(IP_AI_DAY),
      wrongPasswords: createLimiter(IP_WRONG_PASSWORDS),
      joinRequests: createLimiter(IP_JOIN_REQUESTS),
      newRooms: createLimiter(IP_NEW_ROOMS),
      roomLookups: createLimiter(IP_ROOM_LOOKUPS),
    });
  }
  const visitor = visitors.get(ip);
  visitor.lastSeen = Date.now();
  return visitor;
}

// Forget visitors who have been away for a day
setInterval(() => {
  for (const [ip, visitor] of visitors) {
    if (!visitor.open && Date.now() - visitor.lastSeen > DAY) visitors.delete(ip);
  }
}, HOUR).unref();

// The same idea for normal HTTP requests
export function limitRequests(limiterName) {
  return (req, res, next) => {
    const ip = getIp({ headers: req.headers, address: req.socket.remoteAddress });
    const wait = checkAll(getVisitor(ip)[limiterName])();
    if (!wait) return next();
    const time = wait > 90 ? `${Math.ceil(wait / 60)} minutes` : `${wait}s`;
    res.status(429).json({ error: `Too many tries. Try again in ${time}.` });
  };
}

// Socket.IO runs this before it accepts a connection
export function limitConnections(socket, next) {
  const visitor = getVisitor(getIp(socket.handshake));
  if (visitor.open >= IP_CONNECTIONS) {
    return next(new Error("Too many open tabs from your network. Close some and refresh."));
  }
  const wait = checkAll(visitor.connects)();
  if (wait) return next(new Error(`Too many tries. Refresh the page in ${wait}s.`));

  socket.data.visitor = visitor;
  next();
}

// Counts an accepted connection and returns its message and AI checks
export function trackConnection(socket) {
  const { visitor } = socket.data;
  visitor.open++;
  socket.on("disconnect", () => {
    visitor.open--;
    visitor.lastSeen = Date.now();
  });

  return {
    wrongPasswords: visitor.wrongPasswords,
    checkMessageLimit: checkAll(createLimiter(TAB_MESSAGES), visitor.messages),
    checkRequestLimit: checkAll(visitor.joinRequests),
    checkCreatorLimit: checkAll(createLimiter(TAB_CREATOR)),
    checkDeleteLimit: checkAll(createLimiter(TAB_DELETES)),
    checkAiLimit: checkAll(createLimiter(TAB_AI), visitor.ai, visitor.aiDay),
  };
}
