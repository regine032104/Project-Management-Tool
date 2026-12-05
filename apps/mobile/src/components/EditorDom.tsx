'use dom';

import '@cohivra/editor/editor.css';
import { RichEditor } from '@cohivra/editor';
import type { AccentName, PageBody, Scheme } from '@cohivra/shared';
import type { DOMProps } from 'expo/dom';
import { useDomTheme } from './domTheme';

interface Props {
  initial: PageBody;
  scheme: Scheme;
  accent: AccentName;
  editable: boolean;
  placeholder?: string;
  showWordCount?: boolean;
  /** A picture chosen with the phone's photo picker. A new key inserts it. */
  incoming: { key: number; src: string } | null;
  onChange: (body: PageBody) => Promise<void>;
  dom?: DOMProps;
}

/** The same document editor as the computer version, shown inside the phone app. */
export default function EditorDom({ initial, scheme, accent, editable, placeholder, incoming, onChange, showWordCount }: Props) {
  useDomTheme(scheme, accent);
  return <RichEditor initial={initial} editable={editable} placeholder={placeholder} incoming={incoming} onChange={(body) => void onChange(body)} showWordCount={showWordCount} />;
}
