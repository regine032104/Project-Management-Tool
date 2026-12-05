import { DUPLICATE_PROJECT_NAME, projectKey, projectNameTaken } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { router } from 'expo-router';
import { useState } from 'react';
import { Button, Input, Screen } from '../components/ui';

export default function NewProject() {
  const { data, insert, fail } = useWorkspace();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  async function create() {
    if (!name.trim() || busy) return;
    if (projectNameTaken(data.projects, name)) {
      fail(new Error(DUPLICATE_PROJECT_NAME));
      return;
    }
    setBusy(true);
    const created = await insert('projects', { name: name.trim(), description, key: projectKey(name, data.projects.map((p) => p.key)) });
    setBusy(false);
    if (created) router.dismissTo({ pathname: '/tasks', params: { project: created.id } });
  }

  return (
    <Screen>
      <Input label="Name" value={name} onChangeText={setName} autoFocus />
      <Input label="Description (optional)" value={description} onChangeText={setDescription} multiline />
      <Button label="Create project" disabled={busy || !name.trim()} onPress={() => void create()} />
    </Screen>
  );
}
