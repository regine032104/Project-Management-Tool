"use client";
import { useState, type FormEvent } from "react";
import { formatDateTime, memberName } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";

/** Comments on a task or ticket. Typing "@" and a name marks who it is for. */
export function Comments({ taskId }: { taskId: string }) {
  const { data, insert, canEdit } = useWorkspace();
  const [comment, setComment] = useState("");
  const comments = data.comments.filter((c) => c.task_id === taskId);
  const names = data.members.map((m) => `@${m.full_name}`).sort((a, b) => b.length - a.length);
  const pattern = names.length ? new RegExp(`(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g") : null;
  const typing = /@([\p{L}\p{N} ]{0,30})$/u.exec(comment)?.[1].toLowerCase();
  const suggestions = typing === undefined ? [] : data.members.filter((m) => m.full_name.toLowerCase().startsWith(typing) && m.full_name.toLowerCase() !== typing.trim()).slice(0, 5);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (comment.trim() && (await insert("comments", { task_id: taskId, body: comment.trim(), author_id: data.userId }))) setComment("");
  }
  return (
    <section>
      <h3 className="mb-3 text-[1.0625rem] font-bold">Comments</h3>
      <ul className="space-y-2">
        {comments.map((c) => (
          <li key={c.id} className="rise rounded-2xl rounded-tl-md bg-sunken px-4 py-3 text-[0.9375rem]">
            <p className="eyebrow">{memberName(data, c.author_id)} · {formatDateTime(c.created_at)}</p>
            <p className="mt-1 whitespace-pre-wrap break-words">{pattern ? c.body.split(pattern).map((part, i) => (i % 2 ? <strong key={i} className="text-accent">{part}</strong> : part)) : c.body}</p>
          </li>
        ))}
        {!comments.length && <li className="text-sm text-muted">No comments yet.</li>}
      </ul>
      {canEdit && (
        <>
          {!!suggestions.length && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {suggestions.map((m) => <button key={m.id} type="button" className="btn-quiet" onClick={() => setComment(comment.replace(/@[\p{L}\p{N} ]{0,30}$/u, `@${m.full_name} `))}>@{m.full_name}</button>)}
            </div>
          )}
          <form onSubmit={add} className="mt-3 flex gap-2">
            <input className="field" aria-label="New comment" placeholder="Add a comment" value={comment} onChange={(e) => setComment(e.target.value)} />
            <button className="btn-quiet">Add</button>
          </form>
        </>
      )}
    </section>
  );
}
