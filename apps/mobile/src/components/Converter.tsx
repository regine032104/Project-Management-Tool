'use dom';

import { exportBody, importDocument, type Format } from '@cohivra/editor';
import type { PageBody } from '@cohivra/shared';
import type { DOMProps } from 'expo/dom';
import { useEffect } from 'react';

export type Job =
  | { key: number; kind: 'export'; format: Format; title: string; body: PageBody }
  | { key: number; kind: 'import'; name: string; base64: string };

export interface JobResult {
  file?: { name: string; mime: string; base64: string };
  imported?: { title: string; body: PageBody; notes: string[] };
  error?: string;
}

const encode = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

async function run(job: Job): Promise<JobResult> {
  if (job.kind === 'export') {
    const out = await exportBody(job.body, job.title, job.format);
    return { file: { name: out.name, mime: out.mime, base64: await encode(out.blob) } };
  }
  const bytes = Uint8Array.from(atob(job.base64), (c) => c.charCodeAt(0));
  return { imported: await importDocument(new File([bytes], job.name)) };
}

/** Makes and reads document files. It works out of sight, using the same code as the computer version. */
export default function Converter({ job, onDone }: { job: Job; onDone: (result: JobResult) => Promise<void>; dom?: DOMProps }) {
  useEffect(() => {
    void run(job).then(onDone, (e: unknown) => onDone({ error: e instanceof Error ? e.message : 'That file could not be handled.' }));
    // One run for each job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.key]);
  return null;
}
