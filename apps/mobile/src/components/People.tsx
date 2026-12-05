import { useWorkspace } from '@cohivra/shared/react';
import { AddLine } from './Board';
import { CheckRow, Group, Heading } from './ui';

/** Names someone who attends meetings or does tasks. It is only a name; nobody is invited. */
export function AddPerson({ onAdded }: { onAdded?: (userId: string) => void }) {
  const { data, store, addMember } = useWorkspace();
  if (store.mode !== 'local') return null;
  async function add(name: string) {
    const existing = data.members.find((m) => m.full_name.toLowerCase() === name.toLowerCase());
    if (existing) { onAdded?.(existing.user_id); return true; }
    const before = new Set(data.members.map((m) => m.user_id));
    if (!(await addMember('', 'member', name))) return false;
    const added = (await store.load()).members.find((m) => !before.has(m.user_id));
    if (added) onAdded?.(added.user_id);
    return true;
  }
  return <AddLine label="Add a person by name" onAdd={add} />;
}

export function Attendees({ value, disabled, onChange }: { value: string[]; disabled?: boolean; onChange: (ids: string[]) => void }) {
  const { data, store } = useWorkspace();
  return (
    <>
      <Heading>Attendees</Heading>
      <Group>
        {data.members.map((m) => (
          <CheckRow key={m.user_id} title={m.full_name} checked={value.includes(m.user_id)}
            onChange={(on) => { if (!disabled) onChange(on ? [...value, m.user_id] : value.filter((x) => x !== m.user_id)); }} />
        ))}
        {!disabled && store.mode === 'local' && <AddPerson key="add" onAdded={(id) => { if (!value.includes(id)) onChange([...value, id]); }} />}
      </Group>
    </>
  );
}
