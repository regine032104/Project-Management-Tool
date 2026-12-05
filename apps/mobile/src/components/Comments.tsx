import { formatDateTime, memberName } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import { useState } from 'react';
import { Button, Chips, Group, Heading, Input, Row } from './ui';

/** Comments on a task or ticket. Typing "@" and a name marks who it is for. */
export function Comments({ taskId }: { taskId: string }) {
  const { data, insert, canEdit } = useWorkspace();
  const [comment, setComment] = useState('');
  const typing = /@([\p{L}\p{N} ]{0,30})$/u.exec(comment)?.[1]?.toLowerCase();
  const suggestions = typing === undefined ? [] : data.members.filter((m) => m.full_name.toLowerCase().startsWith(typing) && m.full_name.toLowerCase() !== typing.trim()).slice(0, 4);
  return (
    <>
      <Heading>Comments</Heading>
      <Group>
        {data.comments.filter((c) => c.task_id === taskId).map((c) => <Row key={c.id} title={c.body} subtitle={`${memberName(data, c.author_id)} · ${formatDateTime(c.created_at)}`} />)}
      </Group>
      {canEdit && <Input label="New comment" value={comment} onChangeText={setComment} multiline />}
      {!!suggestions.length && <Chips label="Mention" value="" options={suggestions.map((m) => ({ id: m.full_name, label: `@${m.full_name}` }))} onChange={(name) => setComment(comment.replace(/@[\p{L}\p{N} ]{0,30}$/u, `@${name} `))} />}
      {canEdit && <Button label="Post comment" kind="quiet" disabled={!comment.trim()} onPress={() => void insert('comments', { task_id: taskId, body: comment.trim(), author_id: data.userId }).then((row) => { if (row) setComment(''); })} />}
    </>
  );
}
