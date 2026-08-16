"use client";
import { useState } from "react";
import { colorFor, initials, clockTime } from "../lib/avatar";

const EMOJI = ["👍", "❤️", "😂", "🎉", "😮"];

function Ticks({ receipt }) {
  const r = receipt || { delivered: 0, read: 0 };
  const delivered = r.delivered > 0;
  const everyoneRead = r.read > 0 && r.read >= r.delivered;

  return (
    <span
      title={everyoneRead ? "Read" : delivered ? "Delivered" : "Sent"}
      className={"ml-1.5 text-xs " + (everyoneRead ? "text-blue-500" : "text-slate-400")}
    >
      {delivered ? "✓✓" : "✓"}
    </span>
  );
}

function Reactions({ reactions, onReact, id, me }) {
  const entries = Object.entries(reactions || {}).filter(([, u]) => u.length > 0);
  if (entries.length === 0) return null;

  return (
    <div className="flex gap-1 mt-1 flex-wrap">
      {entries.map(([emoji, usernames]) => (
        <button
          key={emoji}
          onClick={() => onReact(id, emoji)}
          title={usernames.join(", ")}
          className={
            "text-xs px-1.5 py-0.5 rounded-full border " +
            (usernames.includes(me)
              ? "bg-indigo-50 border-indigo-200"
              : "bg-white border-slate-200")
          }
        >
          {emoji} {usernames.length}
        </button>
      ))}
    </div>
  );
}

function Picker({ onPick }) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="opacity-0 group-hover:opacity-100 text-xs text-slate-400 hover:text-slate-600 px-1 transition-opacity"
        title="React"
      >
        ☺
      </button>
    );
  }

  return (
    <div className="flex gap-0.5 bg-white border border-slate-200 rounded-full px-1.5 py-0.5 shadow-sm">
      {EMOJI.map((e) => (
        <button
          key={e}
          onClick={() => { onPick(e); setOpen(false); }}
          className="text-sm hover:scale-125 transition-transform"
        >
          {e}
        </button>
      ))}
    </div>
  );
}

export default function Message({ msg, me, grouped, receipt, reactions, onReact }) {
  if (msg.type === "system") {
    return <p className="text-center text-xs text-slate-400 my-3">{msg.text}</p>;
  }

  const mine = msg.username === me;
  const pick = (emoji) => onReact(msg.id, emoji);

  if (mine) {
    return (
      <div className="flex justify-end mb-1 group items-center gap-1">
        <Picker onPick={pick} />
        <div>
          <div className="max-w-[75%] ml-auto px-3 py-2 rounded-xl bg-indigo-50 text-indigo-900 text-sm">
            {msg.text}
            <span className="text-[10px] text-indigo-400 ml-2">{clockTime(msg.at)}</span>
            <Ticks receipt={receipt} />
          </div>
          <div className="flex justify-end">
            <Reactions reactions={reactions} onReact={onReact} id={msg.id} me={me} />
          </div>
        </div>
      </div>
    );
  }

  const c = colorFor(msg.username);

  return (
    <div className={"flex gap-2 group items-start " + (grouped ? "mb-1" : "mb-1 mt-3")}>
      <div className="w-7 shrink-0">
        {!grouped && (
          <span
            className="w-7 h-7 rounded-full text-[10px] flex items-center justify-center"
            style={{ background: c.bg, color: c.fg }}
          >
            {initials(msg.username)}
          </span>
        )}
      </div>
      <div className="min-w-0">
        {!grouped && (
          <p className="text-xs text-slate-500 mb-0.5">
            {msg.username} <span className="text-slate-400">{clockTime(msg.at)}</span>
          </p>
        )}
        <div className="inline-block px-3 py-2 rounded-xl bg-slate-100 text-slate-800 text-sm">
          {msg.text}
        </div>
        <Reactions reactions={reactions} onReact={onReact} id={msg.id} me={me} />
      </div>
      <div className="self-center">
        <Picker onPick={pick} />
      </div>
    </div>
  );
}