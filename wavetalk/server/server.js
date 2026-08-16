import { createServer } from "http";
import os from "os";
import next from "next";
import { WebSocketServer } from "ws";
import { attachRoom } from "./room.js";
import { initDb } from "./db.js";

const dev = process.env.NODE_ENV !== "production";
const port = process.env.PORT || 3000;

const app = next({ dev });
const handle = app.getRequestHandler();

await app.prepare();
await initDb();

const server = createServer((req, res) => handle(req, res));
const wss = new WebSocketServer({ noServer: true });

attachRoom(wss);

server.on("upgrade", (req, socket, head) => {
  const { pathname } = new URL(req.url, `http://${req.headers.host}`);

  if (pathname === "/ws") {
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  } else if (pathname.startsWith("/_next")) {
    return;                      // Next's own hot-reload socket
  } else {
    socket.destroy();
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`\nWaveTalk running`);
  console.log(`  this machine   http://localhost:${port}`);
  for (const [iface, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs) {
      if (a.family === "IPv4" && !a.internal) {
        console.log(`  other machines http://${a.address}:${port}   (${iface})`);
      }
    }
  }
  console.log("");
});