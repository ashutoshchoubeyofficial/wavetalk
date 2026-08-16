"use client";
import { useState, useRef, useEffect, useCallback } from "react";

export default function useChatSocket() {
  const [status, setStatus] = useState("idle");
  const [messages, setMessages] = useState([]);
  const [users, setUsers] = useState([]);
  const [typers, setTypers] = useState([]);
  const [receipts, setReceipts] = useState({});
  const [reactions, setReactions] = useState({});
  const [me, setMe] = useState(null);
  const [error, setError] = useState(null);

  const sock = useRef(null);
  const meRef = useRef(null);
  const nameRef = useRef(null);
  const typingTimer = useRef(null);
  const retryRef = useRef(0);
  const manualClose = useRef(false);
  const unread = useRef(0);

  const ack = (ws, id) => {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "seen", id }));
  };

  const open = useCallback((username) => {
    manualClose.current = false;
    nameRef.current = username;

    setStatus((s) => (s === "joined" ? "joined" : "connecting"));
    setError(null);

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    sock.current = ws;

    ws.onopen = () => {
      retryRef.current = 0;
      ws.send(JSON.stringify({ type: "join", username }));
    };

    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }

      switch (msg.type) {
        case "join_ok":
          setMe(msg.username);
          meRef.current = msg.username;
          setUsers(msg.users);
          setStatus("joined");
          try { localStorage.setItem("wavetalk:name", msg.username); } catch {}
          break;

        case "join_error":
          setError(msg.reason);
          setStatus("idle");
          manualClose.current = true;
          ws.close();
          break;

        case "history": {
          const loaded = msg.messages.map((m) => ({ ...m, id: String(m.id), type: "message" }));
          setMessages(loaded);
          setReceipts(msg.receipts || {});
          setReactions(msg.reactions || {});

          if (document.visibilityState === "visible") {
            for (const m of loaded) {
              if (m.username !== meRef.current) ack(ws, m.id);
            }
          }
          break;
        }

        case "message": {
          const m = { ...msg, id: String(msg.id) };
          setMessages((prev) => [...prev, m]);

          if (m.username !== meRef.current) {
            if (document.visibilityState === "visible") {
              ack(ws, m.id);
            } else {
              unread.current += 1;
              document.title = `(${unread.current}) WaveTalk`;
            }
          }
          break;
        }

        case "system":
          setMessages((prev) => [...prev, { ...msg, id: String(msg.id) }]);
          break;

        case "receipt":
          setReceipts((prev) => ({
            ...prev,
            [String(msg.id)]: { delivered: msg.delivered, read: msg.read },
          }));
          break;

        case "reactions":
          setReactions((prev) => ({ ...prev, [String(msg.id)]: msg.reactions }));
          break;

        case "roster":
          setUsers(msg.users);
          break;

        case "typing_update":
          setTypers((prev) =>
            msg.active
              ? (prev.includes(msg.username) ? prev : [...prev, msg.username])
              : prev.filter((u) => u !== msg.username)
          );
          break;
      }
    };

    ws.onclose = () => {
      sock.current = null;
      if (manualClose.current) return;

      setStatus("disconnected");

      if (nameRef.current) {
        const wait = Math.min(1000 * 2 ** retryRef.current, 10000);
        retryRef.current += 1;
        setTimeout(() => {
          if (!manualClose.current) open(nameRef.current);
        }, wait);
      }
    };

    ws.onerror = () => {
      if (status !== "joined") setError("Could not reach the server");
    };
  }, [status]);

  const connect = useCallback((username) => {
    retryRef.current = 0;
    open(username);
  }, [open]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      unread.current = 0;
      document.title = "WaveTalk";
      for (const m of messages) {
        if (m.type === "message" && m.username !== meRef.current) {
          ack(sock.current, m.id);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [messages]);

  useEffect(() => () => {
    manualClose.current = true;
    if (sock.current) sock.current.close();
  }, []);

  const send = useCallback((text) => {
    const body = text.trim();
    if (!body || !sock.current || sock.current.readyState !== 1) return;
    sock.current.send(JSON.stringify({ type: "chat", text: body }));
    sock.current.send(JSON.stringify({ type: "typing", active: false }));
  }, []);

  const react = useCallback((id, emoji) => {
    if (!sock.current || sock.current.readyState !== 1) return;
    sock.current.send(JSON.stringify({ type: "react", id, emoji }));
  }, []);

  const signalTyping = useCallback(() => {
    if (!sock.current || sock.current.readyState !== 1) return;
    sock.current.send(JSON.stringify({ type: "typing", active: true }));
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      if (sock.current && sock.current.readyState === 1) {
        sock.current.send(JSON.stringify({ type: "typing", active: false }));
      }
    }, 2000);
  }, []);

  return {
    status, messages, users, typers, receipts, reactions, me, error,
    connect, send, react, signalTyping,
  };
}