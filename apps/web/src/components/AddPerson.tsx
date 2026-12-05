"use client";
import { useState } from "react";
import { useWorkspace } from "@cohivra/shared/react";
import { Icon } from "./icons";

/** Names someone who attends meetings or does tasks. It is only a name; nobody is invited. */
export function AddPerson({ onAdded }: { onAdded?: (userId: string) => void }) {
  const { data, store, addMember } = useWorkspace();
  const [name, setName] = useState("");
  if (store.mode !== "local") return null;
  async function add() {
    const value = name.trim();
    if (!value) return;
    const existing = data.members.find((m) => m.full_name.toLowerCase() === value.toLowerCase());
    if (existing) { onAdded?.(existing.user_id); setName(""); return; }
    const before = new Set(data.members.map((m) => m.user_id));
    if (!(await addMember("", "member", value))) return;
    setName("");
    const added = (await store.load()).members.find((m) => !before.has(m.user_id));
    if (added) onAdded?.(added.user_id);
  }
  // Not a form of its own, so it can sit inside the meeting forms.
  return (
    <div className="flex gap-2">
      <input className="field max-w-56" aria-label="Person's name" placeholder="Add a person by name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} />
      <button type="button" className="btn-quiet" disabled={!name.trim()} onClick={() => void add()}><Icon name="plus" className="size-4" />Add</button>
    </div>
  );
}
