import { describe, expect, it } from 'vitest';
import { parseRunRequest } from '@/lib/server/run-schema';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]).toString('base64');
const PDF = Buffer.from('%PDF-1.7\n%test').toString('base64');

const valid = (values: Record<string, unknown> = {}) => ({
  runId: 'run-1',
  threadId: 'thread-1',
  turnId: 'turn-1',
  command: 'Halo',
  mode: 'team',
  agent: 'auto',
  context: { turns: [], preferences: '', notes: [] },
  attachments: [],
  settings: {
    models: { claudeMain: 'a', claudeFast: 'b', geminiMain: 'c', geminiFast: 'd' },
    effort: 'auto',
    search: 'auto',
    maxOutputTokens: { claude: 16_000, gemini: 32_768 },
    instructions: { claude: '', gemini: '' },
  },
  prior: [],
  deepConfirmed: false,
  limits: {},
  clientUsage: { day: '', dayUsd: 0, month: '', monthUsd: 0 },
  ...values,
});

const problem = (values: Record<string, unknown>) => {
  const parsed = parseRunRequest(valid(values));
  return parsed.ok ? null : parsed.error;
};

describe('parseRunRequest', () => {
  it('accepts a normal command and its attachments', () => {
    const parsed = parseRunRequest(
      valid({
        attachments: [
          { kind: 'image', name: 'foto.png', mime: 'image/png', data: PNG },
          { kind: 'pdf', name: 'sop.pdf', mime: 'application/pdf', data: PDF },
          { kind: 'text', name: 'data.csv', mime: 'text/csv', text: 'a,b' },
        ],
      }),
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.request.attachments).toHaveLength(3);
  });

  it('drops fields it does not know', () => {
    const parsed = parseRunRequest(valid({ apiKey: 'sk-ant-secret', isAdmin: true }));
    expect(parsed.ok && Object.keys(parsed.request)).not.toContain('apiKey');
  });

  it.each([
    ['an empty command', { command: '   ' }],
    ['a command that is too long', { command: 'x'.repeat(24_001) }],
    ['an unknown mode', { mode: 'turbo' }],
    ['an id with a path in it', { runId: '../../etc/passwd' }],
    ['too many attachments', { attachments: Array.from({ length: 5 }, () => ({ kind: 'text', name: 'a', mime: 'text/plain', text: 'a' })) }],
    ['negative limits', { limits: { dailyUsd: -1 } }],
    ['a token limit beyond the model', { settings: { ...valid().settings, maxOutputTokens: { claude: 10_000_000, gemini: 32_768 } } }],
  ])('refuses %s', (_name, values) => {
    expect(problem(values)).toMatchObject({ code: 'INVALID_REQUEST', retryable: false });
  });

  it('refuses a file whose content is not what it claims to be', () => {
    const html = Buffer.from('<script>alert(1)</script>').toString('base64');
    expect(problem({ attachments: [{ kind: 'image', name: 'foto.png', mime: 'image/png', data: html }] })?.message).toContain('foto.png');
    expect(problem({ attachments: [{ kind: 'pdf', name: 'a.pdf', mime: 'application/pdf', data: PNG }] })?.message).toContain('a.pdf');
    expect(problem({ attachments: [{ kind: 'image', name: 'x.svg', mime: 'image/svg+xml', data: html }] })).not.toBeNull();
    expect(problem({ attachments: [{ kind: 'pdf', name: 'b.pdf', mime: 'application/pdf', data: 'bukan base64!' }] })).not.toBeNull();
  });

  it('refuses attachments that are too large together', () => {
    const data = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(1_600_000)]).toString('base64');
    const pdf = (name: string) => ({ kind: 'pdf', name, mime: 'application/pdf', data });
    expect(problem({ attachments: [pdf('a.pdf')] })).toBeNull();
    expect(problem({ attachments: [pdf('a.pdf'), pdf('b.pdf')] })).toMatchObject({ code: 'TOO_LARGE' });
  });
});
