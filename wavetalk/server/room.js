import {
  encode, decode, validateName,
  JOIN, CHAT, TYPING, SEEN, REACT,
  JOIN_OK, JOIN_ERROR, MESSAGE, SYSTEM, ROSTER,
  TYPING_UPDATE, HISTORY, RECEIPT, REACTIONS,
  MAX_MESSAGE, ALLOWED_EMOJI,
} from "./protocol.js";

import {
  saveMessage, recentMessages, markRead,
  addReaction, removeReaction,
} from "./db.js";

const clients = new Map();     // socket -> { username, alive }
const receipts = new Map();    // messageId (string) -> Set of usernames who read it
const reactions = new Map();   // messageId (string) -> Map of emoji -> Set of usernames

let counter = 1;

// IDs are strings everywhere: object keys on the client are strings, so a
// numeric id silently fails to match on lookup.
function newId() {
  return `m${Date.now()}-${counter++}`;
}

function roster() {
  return [...clients.values()].filter((c) => c.username).map((c) => c.username);
}

function broadcast(payload, exclude = null) {
  for (const [sock] of clients) {
    if (sock !== exclude && sock.readyState === 1) sock.send(payload);
  }
}

function sendRoster() {
  broadcast(encode(ROSTER, { users: roster() }));
}

function systemNotice(text) {
  broadcast(encode(SYSTEM, { id: newId(), text, at: Date.now() }));
}

function othersOnline() {
  return Math.max(roster().length - 1, 0);
}

function pushReceipt(id) {
  const seen = receipts.get(id);
  if (!seen) return;
  const payload = { id, delivered: othersOnline(), read: seen.size };
  console.log("[receipt]", id, "delivered:", payload.delivered, "read:", payload.read);
  broadcast(encode(RECEIPT, payload));
}

function reactionSnapshot(id) {
  const map = reactions.get(id);
  if (!map) return {};
  const out = {};
  for (const [emoji, users] of map) out[emoji] = [...users];
  return out;
}

function pushReactions(id) {
  broadcast(encode(REACTIONS, { id, reactions: reactionSnapshot(id) }));
}

/* ------------------------------ handlers ------------------------------ */

async function handleJoin(sock, client, msg) {
  if (client.username) return;

  const problem = validateName(msg.username);
  if (problem) {
    sock.send(encode(JOIN_ERROR, { reason: problem }));
    return;
  }

  const name = msg.username.trim();
  const taken = roster().some((u) => u.toLowerCase() === name.toLowerCase());
  if (taken) {
    sock.send(encode(JOIN_ERROR, { reason: "That name is already in the room" }));
    return;
  }

  client.username = name;
  sock.send(encode(JOIN_OK, { username: name, users: roster() }));

  const history = await recentMessages(50);
  if (history.length) {
    const receiptSnapshot = {};
    const reactionState = {};

    for (const m of history) {
      const id = String(m.id);
      m.id = id;

      if (!receipts.has(id)) receipts.set(id, new Set(m.readBy || []));
      receiptSnapshot[id] = {
        delivered: othersOnline(),
        read: receipts.get(id).size,
      };

      if (!reactions.has(id)) {
        const map = new Map();
        for (const [emoji, users] of Object.entries(m.reactions || {})) {
          map.set(emoji, new Set(users));
        }
        reactions.set(id, map);
      }
      reactionState[id] = reactionSnapshot(id);
    }

    sock.send(encode(HISTORY, {
      messages: history,
      receipts: receiptSnapshot,
      reactions: reactionState,
    }));
  }

  systemNotice(`${name} joined the room`);
  sendRoster();
  console.log(`[room] ${name} joined (${clients.size} connected)`);
}

function handleChat(sock, client, msg) {
  if (!client.username) return;
  if (typeof msg.text !== "string") return;

  const text = msg.text.trim().slice(0, MAX_MESSAGE);
  if (!text) return;

  const payload = {
    id: newId(),
    username: client.username,
    text,
    at: Date.now(),
    readBy: [],
    reactions: {},
  };

  receipts.set(payload.id, new Set());
  reactions.set(payload.id, new Map());

  broadcast(encode(MESSAGE, payload));
  saveMessage(payload);          // not awaited: broadcast must not wait on the database
  pushReceipt(payload.id);

  console.log(`[msg] ${payload.username}: ${text}`);
}

function handleSeen(sock, client, msg) {
  if (!client.username) return;

  const id = String(msg.id);
  const seen = receipts.get(id);
  if (!seen) return;
  if (seen.has(client.username)) return;

  seen.add(client.username);
  markRead(id, client.username);
  pushReceipt(id);
}

function handleReact(sock, client, msg) {
  if (!client.username) return;
  if (!ALLOWED_EMOJI.includes(msg.emoji)) return;

  const id = String(msg.id);
  if (!reactions.has(id)) reactions.set(id, new Map());

  const map = reactions.get(id);
  if (!map.has(msg.emoji)) map.set(msg.emoji, new Set());

  const users = map.get(msg.emoji);

  if (users.has(client.username)) {
    users.delete(client.username);
    removeReaction(id, msg.emoji, client.username);
    if (users.size === 0) map.delete(msg.emoji);
  } else {
    users.add(client.username);
    addReaction(id, msg.emoji, client.username);
  }

  pushReactions(id);
}

function handleTyping(sock, client, msg) {
  if (!client.username) return;
  broadcast(
    encode(TYPING_UPDATE, { username: client.username, active: !!msg.active }),
    sock
  );
}

function handleClose(sock) {
  const client = clients.get(sock);
  clients.delete(sock);
  if (client?.username) {
    systemNotice(`${client.username} left the room`);
    sendRoster();
    console.log(`[room] ${client.username} left (${clients.size} connected)`);
  }
}

/* ------------------------------ wiring ------------------------------ */

export function attachRoom(wss) {
  wss.on("connection", (sock) => {
    const client = { username: null, alive: true };
    clients.set(sock, client);

    sock.on("pong", () => { client.alive = true; });

    sock.on("message", (raw) => {
      const msg = decode(raw.toString());
      if (!msg) return;

      if (msg.type === JOIN) handleJoin(sock, client, msg);
      else if (msg.type === CHAT) handleChat(sock, client, msg);
      else if (msg.type === SEEN) handleSeen(sock, client, msg);
      else if (msg.type === REACT) handleReact(sock, client, msg);
      else if (msg.type === TYPING) handleTyping(sock, client, msg);
    });

    sock.on("close", () => handleClose(sock));
    sock.on("error", () => handleClose(sock));
  });

  // Terminates half-open sockets: an unplugged machine never fires a close event.
  const heartbeat = setInterval(() => {
    for (const [sock, client] of clients) {
      if (!client.alive) {
        sock.terminate();
        handleClose(sock);
        continue;
      }
      client.alive = false;
      sock.ping();
    }
  }, 30000);

  wss.on("close", () => clearInterval(heartbeat));
}