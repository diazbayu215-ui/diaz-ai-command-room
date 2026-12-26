import type { RunMode } from '@/types/agents';

export const APP_NAME = 'DIAZ AI COMMAND ROOM';
export const APP_SHORT_NAME = 'DIAZ AI';
export const APP_TAGLINE = 'One Command. Multiple Intelligence. One Result.';
export const OWNER_NAME = 'Diaz';

export const DEFAULT_MODE: RunMode = 'team';

/** Input limits. The attachment budget stays under the 4.5 MB request limit of common serverless hosts. */
export const LIMITS = {
  commandChars: 24_000,
  attachments: 4,
  attachmentBytes: 3_000_000,
  requestBytes: 4_400_000,
  textAttachmentChars: 200_000,
  instructionChars: 2_000,
  preferenceChars: 2_000,
  noteChars: 500,
  notes: 20,
  contextTurns: 40,
  contextTurnChars: 60_000,
  stepTextChars: 400_000,
} as const;

/** How much conversation history travels with every command. */
export const CONTEXT = {
  /** Recent turns that are always sent word for word. */
  recentTurns: 4,
  /** Above this many estimated tokens, older turns are folded into the summary. */
  maxTokens: 6_000,
  /** A single old answer never takes more than this many characters. */
  maxAnswerChars: 6_000,
} as const;
