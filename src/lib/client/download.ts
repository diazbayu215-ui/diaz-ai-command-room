import type { ExportedFile } from '@/lib/storage/export';

/** Hands a file to the browser's own download. Nothing leaves the device. */
export function downloadFile({ name, mime, content }: ExportedFile): void {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // The download reads the address a moment later.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
