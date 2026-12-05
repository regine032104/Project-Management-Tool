import type { CohivraStore, Bucket } from "@cohivra/shared";
import { fileSlug, FORMATS, FORMAT_MIME, type Format } from "@cohivra/editor/formats";

type SavePickerWindow = Window & {
  showSaveFilePicker?: (options: {
    suggestedName: string;
    types: { description: string; accept: Record<string, string[]> }[];
    excludeAcceptAllOption: boolean;
  }) => Promise<FileSystemFileHandle>;
};

const savePickerWindow = () => typeof window === "undefined" ? undefined : window as SavePickerWindow;

export const canPickSaveFile = () => typeof savePickerWindow()?.showSaveFilePicker === "function";

export function pickExportFile(title: string, format?: Format) {
  const formats = format ? FORMATS.filter(({ id }) => id === format) : FORMATS;
  return savePickerWindow()?.showSaveFilePicker?.({
    suggestedName: `${fileSlug(title)}.${format ?? FORMATS[0].id}`,
    types: formats.map(({ id, label }) => ({ description: label, accept: { [FORMAT_MIME[id]]: [`.${id}`] } })),
    excludeAcceptAllOption: true,
  });
}

export function exportFormatFromName(name: string): Format | undefined {
  const extension = /\.([^.]+)$/.exec(name.toLowerCase())?.[1];
  if (extension === "htm") return "html";
  if (extension === "markdown") return "md";
  return FORMATS.find(({ id }) => id === extension)?.id;
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  // Large downloads need the address to stay valid for a moment.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const downloadText = (filename: string, text: string) => downloadBlob(filename, new Blob([text], { type: "text/plain;charset=utf-8" }));

export async function downloadStored(store: CohivraStore, bucket: Bucket, path: string, filename: string) {
  const url = await store.fileUrl(bucket, path);
  if (!url) throw new Error("This file is missing on this device.");
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  a.target = "_blank";
  a.click();
}
