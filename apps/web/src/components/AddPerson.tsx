"use client";
import { useState } from "react";
import { useWorkspace } from "@cohivra/shared/react";
import { Icon } from "./icons";

/**
 * Names the people who attend meetings or do tasks. It is only a name; nobody is invited.
 * Several names can go in at once, separated by commas, and each one can then be picked wherever people are chosen.
 */
export function AddPerson({ onAdded, onAddedMany, label = "Add people by name" }: { onAdded?: (userId: string) => void; onAddedMany?: (userIds: string[]) => void; label?: string }) {
  const { data, store, addMember } = useWorkspace();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  if (store.mode !== "local") return null;
  const names = [...new Set(name.split(/[,;\n]+/).map((n) => n.trim()).filter(Boolean))];

  async function add() {
    if (!names.length || busy) return;
    setBusy(true);
    let members = data.members;
    const ids: string[] = [];
    let failed = false;
    for (const value of names) {
      const existing = members.find((m) => m.full_name.toLowerCase() === value.toLowerCase());
      if (existing) { ids.push(existing.user_id); continue; }
      const before = new Set(members.map((m) => m.user_id));
      if (!(await addMember("", "member", value))) { failed = true; break; }
      members = (await store.load()).members;
      const added = members.find((m) => !before.has(m.user_id));
      if (added) ids.push(added.user_id);
    }
    setBusy(false);
    if (!failed) setName("");
    if (!ids.length) return;
    if (onAddedMany) onAddedMany(ids);
    else ids.forEach((id) => onAdded?.(id));
  }
  // Not a form of its own, so it can sit inside the meeting and task forms.
  return (
    <div className="flex gap-2">
      <input className="field max-w-72" aria-label={label} placeholder={`${label} (commas for several)`} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} />
      <button type="button" className="btn-quiet" disabled={!names.length || busy} onClick={() => void add()}><Icon name="plus" className="size-4" />{names.length > 1 ? `Add ${names.length}` : "Add"}</button>
    </div>
  );
}
