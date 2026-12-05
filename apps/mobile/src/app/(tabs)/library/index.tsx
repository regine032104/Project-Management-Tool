import { formatCitation, safeUrl, space, type CitationStyle, type Reference } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import * as Clipboard from 'expo-clipboard';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Share } from 'react-native';
import Animated from 'react-native-reanimated';
import { Filter, FilterBar } from '../../../components/Filters';
import { Button, Empty, ENTER, EXIT, Group, IconButton, Row, Screen, SearchField, Segmented, T } from '../../../components/ui';

const TYPES = [{ id: '', label: 'All types' }, { id: 'article', label: 'Article' }, { id: 'book', label: 'Book' }, { id: 'conference', label: 'Conference paper' }, { id: 'report', label: 'Report' }, { id: 'web', label: 'Web page' }];
const READ = [{ id: '', label: 'Read or not' }, { id: 'unread', label: 'Not read yet' }, { id: 'read', label: 'Read' }];

export default function References() {
  const { data, update, remove, fail, canEdit } = useWorkspace();
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [read, setRead] = useState('');
  const [tag, setTag] = useState('');
  const [style, setStyle] = useState<CitationStyle>('apa');
  const [selected, setSelected] = useState('');
  const [copied, setCopied] = useState('');
  const tags = [...new Set(data.library_references.flatMap((r) => r.tags))].sort();
  const filtering = !!(query || type || read || tag);
  const shown = data.library_references
    .filter((r) => `${r.title} ${r.authors.join(' ')} ${r.venue} ${r.tags.join(' ')}`.toLowerCase().includes(query.trim().toLowerCase())
      && (!type || r.type === type) && (!read || r.is_read === (read === 'read')) && (!tag || r.tags.includes(tag)))
    .sort((a, b) => a.title.localeCompare(b.title));

  const copy = (id: string, text: string) => void Clipboard.setStringAsync(text).then(() => setCopied(id), fail);
  const confirmDelete = (r: Reference) => Alert.alert('Delete this reference?', r.title, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void remove('library_references', r.id) },
  ]);

  return (
    <>
      <Stack.Screen options={{ headerRight: canEdit ? () => <IconButton icon="add" label="Add a reference" onPress={() => router.push('/new-reference')} /> : undefined }} />
      <Screen>
        <SearchField label="Search references" value={query} onChangeText={setQuery} />
        <FilterBar active={filtering} onClear={() => { setQuery(''); setType(''); setRead(''); setTag(''); }}>
          <Filter label="Type" value={type} onChange={setType} options={TYPES} />
          <Filter label="Read" value={read} onChange={setRead} options={READ} />
          {!!tags.length && <Filter label="Tag" value={tag} onChange={setTag} options={[{ id: '', label: 'All tags' }, ...tags.map((t) => ({ id: t, label: t }))]} />}
        </FilterBar>
        <Segmented label="Citation style" value={style} onChange={(next) => { setStyle(next); setCopied(''); }} options={[{ id: 'apa', label: 'APA 7' }, { id: 'ieee', label: 'IEEE' }]} />
        <Group>
          {shown.map((r) => {
            const href = safeUrl(r.doi ? `https://doi.org/${r.doi}` : r.url);
            return (
              <Row key={r.id} title={r.title} subtitle={`${r.authors.join('; ') || 'Unknown author'} · ${r.year ?? 'n.d.'} · ${r.is_read ? 'Read' : 'Not read yet'}`}
                onPress={() => { setSelected(selected === r.id ? '' : r.id); setCopied(''); }}>
                {selected === r.id && (
                  <Animated.View entering={ENTER} exiting={EXIT} style={{ gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.lg }}>
                    <T selectable>{formatCitation(r, style)}</T>
                    {!!r.abstract && <T selectable tone="muted">{r.abstract}</T>}
                    <Button label={copied === r.id ? 'Copied' : 'Copy citation'} kind="quiet" onPress={() => copy(r.id, formatCitation(r, style))} />
                    {href && <Button label="Open source" kind="quiet" onPress={() => void Linking.openURL(href).catch(fail)} />}
                    {canEdit && <Button label={r.is_read ? 'Mark as not read' : 'Mark as read'} kind="quiet" onPress={() => void update('library_references', r.id, { is_read: !r.is_read })} />}
                    {canEdit && <Button label="Delete" kind="danger" onPress={() => confirmDelete(r)} />}
                  </Animated.View>
                )}
              </Row>
            );
          })}
        </Group>
        {!!shown.length && <Button label="Send this list" kind="quiet" onPress={() => void Share.share({ message: shown.map((r) => formatCitation(r, style)).join('\n\n') }).catch(fail)} />}
        {!shown.length && <Empty icon="library-outline">{filtering ? 'No references match these filters.' : 'No references yet. Tap + to add one from a link or a file.'}</Empty>}
      </Screen>
    </>
  );
}
