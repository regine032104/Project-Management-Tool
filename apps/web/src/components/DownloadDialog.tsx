"use client";
import { useState } from "react";
import type { PageBody } from "@cohivra/shared";
import { FORMATS, FORMAT_NOTES, type Format } from "@cohivra/editor/formats";
import { useWorkspace } from "@cohivra/shared/react";
import { canPickSaveFile, downloadBlob, pickExportFile } from "@/lib/download";
import { Icon } from "./icons";
import { Modal } from "./ui";

/** Choose a format, then save the file or hand it to another app. */
export function DownloadDialog({ title, body, onClose }: { title: string; body: () => Promise<PageBody> | PageBody; onClose: () => void }) {
  const { fail } = useWorkspace();
  const [format, setFormat] = useState<Format>("docx");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const canChooseFile = canPickSaveFile();

  async function make() {
    const { exportBody } = await import("@cohivra/editor");
    return exportBody(await body(), title, format);
  }
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    try { await work(); } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) { setProblem("The export could not be completed. Try again."); fail(e); }
    } finally {
      setBusy(false);
    }
  }
  const save = () => run(async () => {
    // Open the picker during the button press, before imports or export work.
    const picking = pickExportFile(title, format);
    if (!picking) {
      const file = await make();
      downloadBlob(file.name, file.blob);
      return;
    }
    const target = await picking;
    const { blob } = await make();
    await blob.stream().pipeTo(await target.createWritable());
  });
  const send = () => run(async () => {
    const file = await make();
    const files = [new File([file.blob], file.name, { type: file.mime })];
    if (navigator.canShare?.({ files })) await navigator.share({ files, title });
    else { downloadBlob(file.name, file.blob); setProblem("This browser cannot send files directly, so it was downloaded. Attach it to an email or add it to Google Drive."); }
  });

  return (
    <Modal title="Download" onClose={onClose}>
      {() => (
        <div className="space-y-4">
          <fieldset className="group-list" disabled={busy}>
            <legend className="sr-only">File format</legend>
            {FORMATS.map((o) => (
              <label key={o.id} className={`flex cursor-pointer items-start gap-3 px-4 py-3 ${format === o.id ? "bg-accent-soft" : ""}`}>
                <input type="radio" name="format" className="mt-1 size-4 accent-[var(--c-accent)]" checked={format === o.id} onChange={() => setFormat(o.id)} />
                <span><span className="block text-[0.9375rem] font-semibold">{o.label}</span><span className="block text-[0.8125rem] text-muted">{FORMAT_NOTES[o.id]}</span></span>
              </label>
            ))}
          </fieldset>
          {!canChooseFile && <p className="text-[0.8125rem] text-muted">To choose a folder and filename, turn on the option to ask where to save files in your browser’s download settings.</p>}
          {problem && <p role="status" className="text-sm text-signal">{problem}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-quiet" disabled={busy} onClick={() => void send()}><Icon name="share" className="size-4" />Send</button>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}><Icon name="download" className="size-4" />{busy ? "Preparing…" : canChooseFile ? "Save As" : "Download"}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}
