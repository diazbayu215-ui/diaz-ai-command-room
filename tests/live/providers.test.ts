import { existsSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { readServerConfig } from '@/config/env';
import { createAgents } from '@/lib/agents';
import type { AgentProvider, PromptPart, ProviderRequest } from '@/lib/agents/provider';
import { prepareRun } from '@/lib/orchestrator/engine';
import { costOf } from '@/lib/usage/cost';
import { UsageLedger } from '@/lib/usage/ledger';
import { MemoryUsageStore } from '@/lib/usage/store';
import type { AgentId } from '@/types/agents';
import type { RunEvent } from '@/types/run';
import { pdfWith, RED_PNG } from '@tests/helpers/files';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

/** The engine refuses whatever could cost more than this. */
const MOST_USD = 0.75;

const config = readServerConfig({
  ...process.env,
  DEMO_MODE: 'false',
  USAGE_STORE: 'memory',
  DAILY_BUDGET_USD: String(MOST_USD),
  MONTHLY_BUDGET_USD: String(MOST_USD),
  CLAUDE_MAX_OUTPUT_TOKENS: '6000',
  GEMINI_MAX_OUTPUT_TOKENS: '6000',
});
const agents = createAgents(config);
const VARIABLES: Record<AgentId, string> = { claude: 'ANTHROPIC_API_KEY', gemini: 'GEMINI_API_KEY' };
const MODELS: Record<AgentId, [main: string, fast: string]> = {
  claude: [config.models.claudeMain, config.models.claudeFast],
  gemini: [config.models.geminiMain, config.models.geminiFast],
};

let spentUsd = 0;
afterAll(() => console.log(`Biaya tes live ini menurut harga yang dikonfigurasi: US$${spentUsd.toFixed(4)}`));

async function ask(provider: AgentProvider, model: string, parts: PromptPart[], more: Partial<ProviderRequest> = {}) {
  let streamed = '';
  const result = await provider.run({
    step: `${provider.agent}.answer`,
    model,
    system: 'Jawab dalam bahasa Indonesia, sesingkat mungkin.',
    parts,
    effort: 'low',
    maxOutputTokens: 3_000,
    signal: new AbortController().signal,
    timeoutMs: 120_000,
    onText: (text) => (streamed += text),
    ...more,
  });
  const cost = costOf(result.usage, config);
  spentUsd += cost.costUsd;
  expect(streamed).toBe(result.text);
  expect(result.finish).toBe('complete');
  expect(cost).toMatchObject({ priced: true });
  expect(cost.costUsd).toBeGreaterThan(0);
  return result;
}

describe.each(['claude', 'gemini'] as const)('%s, with a key that is not valid', (agent) => {
  const wrong = createAgents({ ...config, keys: { claude: 'kunci-uji-tidak-berlaku', gemini: 'kunci-uji-tidak-berlaku' } })[agent]!;
  const refused = { safe: { code: 'AUTH_FAILED', message: expect.stringContaining(VARIABLES[agent]) } };

  it('the connection check is refused, and the app says which key to look at', async () => {
    await expect(wrong.check(MODELS[agent][0])).rejects.toMatchObject(refused);
  });

  it('a command is refused in the same way', async () => {
    await expect(ask(wrong, MODELS[agent][0], [{ type: 'text', text: 'Halo' }])).rejects.toMatchObject(refused);
  });
});

describe.each(['claude', 'gemini'] as const)('%s, live', (agent) => {
  const provider = agents[agent]!;
  const live = it.skipIf(!config.keys[agent]);

  live.each(MODELS[agent])('%s is available and streams an answer', async (model) => {
    await provider.check(model);
    const { text } = await ask(provider, model, [{ type: 'text', text: 'Tulis satu kata saja: apa ibu kota Provinsi Jawa Barat?' }]);
    expect(text).toMatch(/bandung/i);
  });

  live('reads a picture, a PDF and a text file', async () => {
    const { text } = await ask(provider, MODELS[agent][0], [
      { type: 'attachment', attachment: { kind: 'image', name: 'warna.png', mime: 'image/png', data: RED_PNG.toString('base64') } },
      { type: 'attachment', attachment: { kind: 'pdf', name: 'kode.pdf', mime: 'application/pdf', data: pdfWith('KODE BIRU 42').toString('base64') } },
      { type: 'attachment', attachment: { kind: 'text', name: 'cacat.csv', mime: 'text/csv', text: 'jam,cacat\n08.00,17\n' } },
      { type: 'text', text: 'Sebutkan warna gambar, angka di PDF, dan jumlah cacat di CSV.' },
    ]);
    expect(text).toMatch(/merah/i);
    expect(text).toContain('42');
    expect(text).toContain('17');
  });
});

describe.skipIf(!config.keys.gemini)('Google Search, live', () => {
  it('brings sources and the search suggestions Google wants to be shown', async () => {
    const result = await ask(
      agents.gemini!,
      config.models.geminiMain,
      [{ type: 'text', text: 'Cari di web: apa judul standar ISO 2808? Sebutkan sumbernya.' }],
      { search: true },
    );
    expect(result.searchQueries.length).toBeGreaterThan(0);
    expect(result.sources.length).toBeGreaterThan(0);
    for (const { url } of result.sources) expect(url).toMatch(/^https:\/\//);
    expect(result.searchSuggestions).toContain('<');
  });
});

describe.skipIf(!config.keys.claude || !config.keys.gemini)('TEAM, live', () => {
  it('lets both agents answer the same command and Claude merge them', async () => {
    const deps = { config, agents, ledger: new UsageLedger(new MemoryUsageStore(), config) };
    const prepared = await prepareRun(
      {
        runId: 'live',
        threadId: 'live',
        turnId: 'live',
        command: 'Dalam 5 kalimat: apakah viskositas atau jarak spray yang lebih dulu diperiksa untuk mengurangi orange peel?',
        mode: 'team',
        agent: 'auto',
        context: { turns: [], preferences: '', notes: ['Lini painting plastik, cat waterborne.'] },
        attachments: [],
        settings: {
          models: config.models,
          effort: 'low',
          search: 'off',
          maxOutputTokens: config.maxOutputTokens,
          instructions: { claude: '', gemini: '' },
        },
        prior: [],
        deepConfirmed: false,
        limits: {},
        clientUsage: { day: '', dayUsd: 0, month: '', monthUsd: 0 },
      },
      deps,
    );
    if (!prepared.ok) throw new Error(prepared.error.message);
    const events: RunEvent[] = [];
    await prepared.execute((event) => void events.push(event), new AbortController().signal);

    const failures = events.flatMap((event) => (event.type === 'step.failed' ? [`${event.step}: ${event.error.message}`] : []));
    expect(failures).toEqual([]);
    const results = new Map(events.flatMap((event) => (event.type === 'step.completed' ? [[event.step, event.result] as const] : [])));
    expect([...results.keys()].sort()).toEqual(['brief', 'claude.analysis', 'claude.final', 'gemini.analysis']);
    const finished = events.find((event) => event.type === 'run.finished')!;
    spentUsd += finished.costUsd;
    expect(finished).toMatchObject({ outcome: 'completed', collaboration: 'both', missing: [] });

    // The agreed form: a brief that can be read, and a list of disagreements the app can show.
    expect(results.get('brief')!.brief).toMatchObject({ goal: expect.any(String), claudeSpecialist: expect.any(String) });
    const final = results.get('claude.final')!;
    expect(final.dissent).toBeInstanceOf(Array);
    expect(final.text).not.toContain('PERBEDAAN_PENDAPAT');
    for (const step of ['claude.analysis', 'gemini.analysis', 'claude.final'] as const) {
      const { model, text } = results.get(step)!;
      console.log(`\n--- ${step} (${model})\n${text}`);
    }
  });
});
