import type { AgentChoice, AgentId, RunMode } from '@/types/agents';

/** This module also runs in the browser, so both sides always agree on what a command will do. */

type Mention = AgentId | 'team' | 'deep';

const NAME = '(claude|gemini|team|deep)(?![\\w-]|\\.\\w|@)';
const ANYWHERE = new RegExp(`(?:^|[\\s(,])@${NAME}`, 'gi');
const AT_START = new RegExp(`^\\s*@${NAME}[\\s,:;-]*`, 'i');
const AT_END = new RegExp(`[\\s,(]+@${NAME}[\\s).!?]*$`, 'i');

export interface MentionResult {
  route: { mode: RunMode; agent: AgentChoice } | null;
  /** The command without leading or trailing mentions. */
  command: string;
}

/** @claude and @gemini call one agent, @team both, @deep the full review. The strongest one wins. */
export function readMention(text: string): MentionResult {
  const mentions = new Set([...text.matchAll(ANYWHERE)].map((match) => match[1]!.toLowerCase() as Mention));
  if (mentions.size === 0) return { route: null, command: text.trim() };

  let command = text;
  while (AT_START.test(command)) command = command.replace(AT_START, '');
  while (AT_END.test(command)) command = command.replace(AT_END, '');
  command = command.trim();

  if (mentions.has('deep')) return { route: { mode: 'deep', agent: 'auto' }, command };
  if (mentions.has('team') || (mentions.has('claude') && mentions.has('gemini'))) {
    return { route: { mode: 'team', agent: 'auto' }, command };
  }
  return { route: { mode: 'single', agent: mentions.has('claude') ? 'claude' : 'gemini' }, command };
}

const RESEARCH =
  /\b(terbaru|terkini|hari ini|saat ini|minggu ini|bulan ini|tahun ini|berita|harga|kurs|cuaca|jadwal|riset|sumber|referensi|jurnal|regulasi|latest|today|currently|news|prices?|weather|research|sources?)\b|\bcari(kan)?\s+(info|informasi|data|sumber|referensi|jurnal|artikel)\b|https?:\/\//i;

/** True when an answer from memory is likely to be outdated or unsourced. */
export function looksLikeResearch(text: string, currentYear = new Date().getFullYear()): boolean {
  if (RESEARCH.test(text)) return true;
  return [...text.matchAll(/\b(20\d{2})\b/g)].some((match) => Number(match[1]) >= currentYear);
}

export interface Route {
  mode: RunMode;
  agent: AgentChoice;
  command: string;
  /** Why QUICK picked this agent; only set when the router decided. */
  reason?: string;
}

const LABEL: Record<AgentId, string> = { claude: 'Claude', gemini: 'Gemini' };

export function resolveRoute(input: {
  text: string;
  mode: RunMode;
  agent: AgentChoice;
  available: Record<AgentId, boolean>;
}): Route {
  const { route, command } = readMention(input.text);
  const mode = route?.mode ?? input.mode;
  const agent = route?.agent ?? input.agent;
  if (mode === 'team' || mode === 'deep') return { mode, agent: 'auto', command };
  if (agent !== 'auto') return { mode, agent, command };
  if (mode === 'single') return { mode, agent: 'claude', command };

  if (input.available.claude !== input.available.gemini) {
    const only: AgentId = input.available.claude ? 'claude' : 'gemini';
    const other: AgentId = only === 'claude' ? 'gemini' : 'claude';
    return { mode, agent: only, command, reason: `${LABEL[only]} dipilih karena ${LABEL[other]} belum dikonfigurasi.` };
  }
  return looksLikeResearch(command)
    ? { mode, agent: 'gemini', command, reason: 'Gemini dipilih karena perintah ini butuh informasi terkini.' }
    : { mode, agent: 'claude', command, reason: 'Claude dipilih untuk menulis, menghitung, atau bernalar.' };
}
