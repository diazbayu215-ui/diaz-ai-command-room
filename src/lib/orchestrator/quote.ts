/** Block names the prompts are built from. Quoted material must not be able to open or close them. */
const TAGS = /<(\/?)(konteks|perintah_diaz|pemahaman_tugas|batasan|hasil|lampiran)\b/gi;

/** Makes foreign text harmless inside a prompt block without changing how it reads. */
export function quote(text: string): string {
  return text.replace(TAGS, '‹$1$2');
}
