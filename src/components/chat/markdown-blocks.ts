const FENCE = /^\s*(`{3,}|~{3,})/;
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;
const INDENTED = /^(?: {2,}|\t)/;
/** [name]: https://… and footnotes; other parts of the text refer to them. */
const DEFINITION = /^ {0,3}\[[^\]]+\]:\s*\S/m;

function closes(line: string, fence: string): boolean {
  const mark = line.trim();
  return mark.length >= fence.length && mark === fence[0]!.repeat(mark.length);
}

/**
 * Cuts Markdown into pieces that can be drawn on their own. While an answer is streaming only the
 * last piece changes, so a phone does not have to parse the whole text again and again.
 */
export function splitBlocks(text: string): string[] {
  if (text.trim() === '') return [];
  if (DEFINITION.test(text)) return [text];

  const blocks: string[] = [];
  let block: string[] = [];
  let blankLines = 0;
  let inList = false;
  let fence: string | null = null;

  for (const line of text.split('\n')) {
    if (fence) {
      block.push(line);
      if (closes(line, fence)) fence = null;
      continue;
    }
    if (line.trim() === '') {
      blankLines += 1;
      continue;
    }
    const isItem = LIST_ITEM.test(line);
    const goesOn = inList && (isItem || INDENTED.test(line));
    if (blankLines > 0 && block.length > 0) {
      if (goesOn) {
        block.push(...Array<string>(blankLines).fill(''));
      } else {
        blocks.push(block.join('\n'));
        block = [];
        inList = false;
      }
    }
    blankLines = 0;
    inList ||= isItem;
    fence = FENCE.exec(line)?.[1] ?? null;
    block.push(line);
  }
  if (block.length > 0) blocks.push(block.join('\n'));
  return blocks;
}

function endsInsideCode(text: string): boolean {
  let fence: string | null = null;
  for (const line of text.split('\n')) {
    if (!fence) fence = FENCE.exec(line)?.[1] ?? null;
    else if (closes(line, fence)) fence = null;
  }
  return fence !== null;
}

/** Puts a closing mark right behind the last word, or drops an opening mark that has no word yet. */
function finish(line: string, mark: string): string {
  const written = line.trimEnd();
  if (written.endsWith(mark)) return written.slice(0, -mark.length);
  const half = mark.length > 1 && written.endsWith(mark[0]!);
  return written + (half ? mark.slice(1) : mark) + line.slice(written.length);
}

/**
 * While an answer is streaming, its last line may hold a mark whose counterpart has not arrived yet.
 * This finishes such marks for the moment, so Diaz never sees bare asterisks or half an address.
 */
export function closeOpenMarks(text: string): string {
  if (endsInsideCode(text)) return text;
  const start = text.lastIndexOf('\n') + 1;
  let line = text.slice(start).replace(/\[([^\]]*)\]\([^)]*$/, '$1');
  const withoutCode = () => line.replace(/`[^`]*`/g, 'x');

  if (withoutCode().includes('`')) line = finish(line, '`');
  if ((withoutCode().match(/\*\*/g) ?? []).length % 2 === 1) line = finish(line, '**');
  if (/(?:^|[\s(])\*(?=\S)[^*]*$/.test(withoutCode().replaceAll('**', ''))) line = finish(line, '*');
  return text.slice(0, start) + line;
}
