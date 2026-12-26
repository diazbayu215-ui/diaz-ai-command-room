import { LIMITS } from '@/config/app';
import type { PublicConfig } from '@/types/api';
import type { DraftFile } from '@/types/chat';
import { newId } from './id';

/** Its message says what Diaz can do about it. */
export class FileRejected extends Error {}

const TEXT_NAME =
  /\.(txt|md|markdown|csv|tsv|jsonl?|xml|ya?ml|log|ini|toml|sql|html?|css|[cm]?[jt]sx?|py|java|kt|c|h|cpp|hpp|cs|go|rs|php|rb|sh|ps1|bat|gcode|nc)$/i;
const TEXT_TYPE = /^(text\/|application\/(json|xml|csv|x-yaml|yaml|sql|javascript)$)/;

const ADVICE: readonly (readonly [RegExp, string])[] = [
  [/\.(xlsx?|xlsm|ods)$/i, 'belum didukung. Simpan dulu sebagai CSV atau PDF.'],
  [/\.(docx?|pptx?|odt|odp|rtf)$/i, 'belum didukung. Simpan dulu sebagai PDF atau teks.'],
];

/** What the file picker offers. */
export const ACCEPTED_FILES = 'image/*,application/pdf,text/*,.csv,.tsv,.json,.md,.log,.xml,.yaml,.yml,.sql,.py,.ts,.js';

/** Both providers scale larger images down anyway, so more pixels would only cost upload time. */
const IMAGE_SIDE = 1_568;
const PNG_BYTES = 1_000_000;

async function readText(file: File): Promise<Pick<DraftFile, 'blob' | 'mime'>> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length === 0) throw new FileRejected(`“${file.name}” kosong.`);
  if (bytes.includes(0)) throw new FileRejected(`“${file.name}” bukan file teks.`);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Excel on Windows still saves CSV files this way.
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  if (text.length > LIMITS.textAttachmentChars) {
    throw new FileRejected(`“${file.name}” terlalu panjang, maksimal ${LIMITS.textAttachmentChars.toLocaleString('id-ID')} karakter.`);
  }
  const mime = file.type.startsWith('text/') ? file.type : 'text/plain';
  return { blob: new Blob([text], { type: mime }), mime };
}

async function readPdf(file: File): Promise<Pick<DraftFile, 'blob' | 'mime'>> {
  if (!(await file.slice(0, 1_024).text()).includes('%PDF-')) throw new FileRejected(`“${file.name}” bukan PDF yang sah.`);
  return { blob: file, mime: 'application/pdf' };
}

const encode = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.86));

/** Redraws the picture, which also removes hidden data such as the place where a photo was taken. */
async function readImage(file: File): Promise<Pick<DraftFile, 'blob' | 'mime'>> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new FileRejected(`“${file.name}” tidak bisa dibuka sebagai gambar. Pakai JPEG, PNG, atau WebP.`);
  const scale = Math.min(1, IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const paper = canvas.getContext('2d')!;
  // JPEG has no transparency; without this, clear areas turn black.
  paper.fillStyle = '#fff';
  paper.fillRect(0, 0, canvas.width, canvas.height);
  paper.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  // Screenshots stay sharp as PNG; photos are far smaller as JPEG.
  const png = file.type === 'image/png' ? await encode(canvas, 'image/png') : null;
  const blob = png && png.size <= PNG_BYTES ? png : await encode(canvas, 'image/jpeg');
  if (!blob) throw new FileRejected(`“${file.name}” gagal diproses. Coba gambar yang lebih kecil.`);
  return { blob, mime: blob.type };
}

/** Prepares a chosen file for sending, or throws FileRejected with the reason. */
export async function readFile(file: File): Promise<DraftFile> {
  const { name, type } = file;
  const build = (kind: DraftFile['kind'], content: Pick<DraftFile, 'blob' | 'mime'>): DraftFile => ({
    id: newId(),
    kind,
    name,
    ...content,
    size: content.blob.size,
  });
  const advice = ADVICE.find(([pattern]) => pattern.test(name))?.[1];
  if (advice) throw new FileRejected(`“${name}” ${advice}`);
  if (type === 'application/pdf' || /\.pdf$/i.test(name)) return build('pdf', await readPdf(file));
  if (TEXT_NAME.test(name) || TEXT_TYPE.test(type)) return build('text', await readText(file));
  if (type.startsWith('image/')) return build('image', await readImage(file));
  throw new FileRejected(`“${name}” belum didukung. Pakai gambar, PDF, atau file teks.`);
}

/** Adds files as long as they fit into one command. */
export function addFiles(
  present: readonly DraftFile[],
  added: readonly DraftFile[],
  limits: Pick<PublicConfig['limits'], 'attachments' | 'attachmentBytes'>,
): { files: DraftFile[]; problems: string[] } {
  const files = [...present];
  const problems: string[] = [];
  for (const file of added) {
    const total = files.reduce((sum, item) => sum + item.size, file.size);
    if (files.length >= limits.attachments) {
      problems.push(`“${file.name}” tidak ditambahkan: maksimal ${limits.attachments} file per perintah.`);
    } else if (total > limits.attachmentBytes) {
      problems.push(`“${file.name}” tidak ditambahkan: total lampiran maksimal ${limits.attachmentBytes / 1e6} MB.`);
    } else {
      files.push(file);
    }
  }
  return { files, problems };
}
