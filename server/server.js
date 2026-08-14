// Group Chat Server — HTTP (serves the client) + WebSocket (chat) on one port.
// Run:  npm install ws  &&  node server.js

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;

/* ---------- 1. HTTP server: hands index.html to every browser that asks ---------- */
const server = http.createServer((req, res) => {
  const file = req.url === '/' ? 'index.html' : path.basename(req.url);
  fs.readFile(path.join(__dirname, file), (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('404 Not Found');
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

/* ---------- 2. WebSocket server, sharing the same port ---------- */
const wss = new WebSocketServer({ server });
const users = new Map();               // ws  ->  username

const send = (ws, obj) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(obj));
const broadcast = (obj, except) => {
  for (const client of wss.clients) if (client !== except) send(client, obj);
};
const roster = () => broadcast({ type: 'users', users: [...users.values()] });

// Keeps names unique so "Asha" and "Asha" don't blur together in the log.
function uniqueName(raw) {
  let name = (raw || '').trim().replace(/\s+/g, ' ').slice(0, 20) || 'Anonymous';
  const taken = new Set(users.values());
  if (!taken.has(name)) return name;
  let n = 2;
  while (taken.has(`${name} (${n})`)) n++;
  return `${name} (${n})`;
}

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }   // ignore malformed frames

    if (msg.type === 'join' && !users.has(ws)) {
      const name = uniqueName(msg.username);
      users.set(ws, name);
      send(ws, { type: 'welcome', username: name, ts: Date.now() });
      broadcast({ type: 'system', text: `${name} joined the room`, ts: Date.now() }, ws);
      roster();
      console.log(`[join]  ${name}  (${req.socket.remoteAddress})  online: ${users.size}`);
    }

    else if (msg.type === 'chat' && users.has(ws)) {
      const text = String(msg.text ?? '').trim().slice(0, 500);
      if (!text) return;
      broadcast({ type: 'chat', username: users.get(ws), text, ts: Date.now() });
      console.log(`[msg]   ${users.get(ws)}: ${text}`);
    }
  });

  // Graceful disconnect: tab closed, network dropped, or terminated by heartbeat.
  const leave = () => {
    const name = users.get(ws);
    if (!name) return;
    users.delete(ws);
    broadcast({ type: 'system', text: `${name} left the room`, ts: Date.now() });
    roster();
    console.log(`[leave] ${name}  online: ${users.size}`);
  };
  ws.on('close', leave);
  ws.on('error', () => { leave(); ws.terminate(); });
});

/* ---------- 3. Heartbeat: drop half-open sockets (unplugged cable, killed VM) ---------- */
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }   // fires 'close' -> leave()
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

server.listen(PORT, () => {
  console.log(`Chat server listening on port ${PORT}`);
  for (const [iface, addrs] of Object.entries(require('os').networkInterfaces())) {
    for (const a of addrs) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  clients open  http://${a.address}:${PORT}   (${iface})`);
    }
  }
  console.log(`  on this machine  http://localhost:${PORT}`);
});