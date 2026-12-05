"use client";
import { useWorkspace } from "@cohivra/shared/react";
import { AddPerson } from "./AddPerson";

export function Attendees({ value, disabled, onChange }: { value: string[]; disabled?: boolean; onChange: (ids: string[]) => void }) {
  const { data } = useWorkspace();
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <legend className="eyebrow mb-1.5 px-1">Attendees</legend>
      <div className="flex flex-wrap gap-2">
        {data.members.map((m) => (
          <label key={m.user_id} className="pressable flex min-h-11 cursor-pointer items-center gap-2.5 rounded-full bg-sunken py-1.5 pl-2 pr-4 text-[0.9375rem] font-medium has-checked:bg-accent-soft">
            <input type="checkbox" className="check" checked={value.includes(m.user_id)} onChange={(e) => onChange(e.target.checked ? [...value, m.user_id] : value.filter((x) => x !== m.user_id))} />
            {m.full_name}
          </label>
        ))}
      </div>
      {!disabled && <AddPerson onAdded={(id) => onChange(value.includes(id) ? value : [...value, id])} />}
    </fieldset>
  );
}
