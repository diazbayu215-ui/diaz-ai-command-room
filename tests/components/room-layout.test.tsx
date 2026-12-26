// @vitest-environment jsdom
import { act as settle, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomLayout } from '@/components/room-layout';
import { ApiFailure } from '@/lib/client/api';
import type { ProviderStatus, UsageReport } from '@/types/api';
import type { AgentId } from '@/types/agents';
import type { SafeError } from '@/types/run';
import { liveConfig, renderRoom, streamOf } from '@tests/helpers/room';
import { AT, done, finish, play, turnOf } from '@tests/helpers/runs';

const open = (options?: Parameters<typeof renderRoom>[1], onSignedOut: () => void = () => undefined) =>
  renderRoom(<RoomLayout onSignedOut={onSignedOut} />, options);

const command = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Perintah untuk tim' });
const send = () => screen.getByRole('button', { name: 'Kirim' });
const sidebar = () => within(screen.getByRole('complementary', { name: 'Percakapan dan pengaturan' }));
const finished = turnOf(play([done('brief'), done('claude.analysis'), done('gemini.analysis'), done('claude.final', { text: 'Turunkan viskositas.' }), finish()]));

const status = (agent: AgentId, state: ProviderStatus['state'], error?: SafeError): ProviderStatus => ({
  agent,
  state,
  model: 'x',
  modelLabel: agent === 'claude' ? 'Claude Opus 5.6' : 'Gemini Helium',
  checkedAt: AT,
  ...(error ? { error } : {}),
});

const spending = (values: Partial<UsageReport['snapshot']>): UsageReport => ({
  snapshot: { day: '2026-12-26', month: '2026-12', dayUsd: 0, monthUsd: 0, dayLimitUsd: 5, monthLimitUsd: 50, ratio: 0, level: 'ok', durable: true, ...values },
  byAgent: { claude: { costUsd: 0, calls: 0, input: 0, output: 0, searches: 0 }, gemini: { costUsd: 0, calls: 0, input: 0, output: 0, searches: 0 } },
  byDay: [],
  recent: [],
  averages: {},
});

describe('the header', () => {
  it('names the app, the active mode and both connections in words', async () => {
    const readStatus = vi.fn(async () => [status('claude', 'connected'), status('gemini', 'error', { code: 'AUTH_FAILED', message: 'API key Gemini ditolak.', retryable: false })]);
    const { store, user } = await open({ api: { readStatus } });
    await settle(() => store.refreshStatus(false));
    const header = within(screen.getByRole('banner'));
    expect(header.getByRole('heading', { level: 1 }).textContent).toBe('DIAZ AI COMMAND ROOM');
    expect(header.getByText('Mode TEAM')).toBeTruthy();
    await user.click(header.getByRole('button', { name: 'Status koneksi. Claude terhubung, Gemini bermasalah' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Status koneksi' }));
    expect(sheet.getByText('API key Gemini ditolak.')).toBeTruthy();
    await user.click(sheet.getByRole('button', { name: 'Periksa ulang' }));
    expect(readStatus).toHaveBeenLastCalledWith(expect.objectContaining({ claudeMain: 'claude-opus-5-6' }), true);
  });

  it('makes clear that a DEMO is not the real thing', async () => {
    await open({ config: { ...liveConfig(), demo: true } });
    expect(screen.getByText(/Jawaban di sini contoh, bukan dari Claude atau Gemini/)).toBeTruthy();
  });
});

describe('an empty conversation', () => {
  it('offers examples that can still be edited before sending', async () => {
    const { user, api } = await open();
    expect(screen.getByText('One Command. Multiple Intelligence. One Result.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /orange peel/ }));
    expect(command().value).toContain('orange peel');
    expect(document.activeElement).toBe(command());
    expect(api.startRun).not.toHaveBeenCalled();
  });
});

describe('conversations', () => {
  it('are listed; one can be opened, and a new one starts empty', async () => {
    const { user } = await open({ turns: [finished] });
    expect(screen.getByText('Turunkan viskositas.')).toBeTruthy();
    await user.click(sidebar().getByRole('button', { name: 'Percakapan baru' }));
    expect(screen.queryByText('Turunkan viskositas.')).toBeNull();
    await user.click(sidebar().getByRole('button', { name: /^Orange peel/ }));
    expect(await screen.findByText('Turunkan viskositas.')).toBeTruthy();
  });

  it('can be renamed and carry notes the agents always get', async () => {
    const { user, store } = await open({ turns: [finished] });
    await user.click(sidebar().getByRole('button', { name: 'Menu Orange peel' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Percakapan' }));
    const title = sheet.getByRole('textbox', { name: 'Judul' });
    await user.clear(title);
    await user.type(title, 'Painting line 2');
    await user.type(sheet.getByRole('textbox', { name: 'Catatan baru' }), 'Booth nomor 2{Enter}');
    expect(store.getState().threads[0]).toMatchObject({ title: 'Painting line 2', notes: ['Booth nomor 2'] });
    await user.click(sheet.getByRole('button', { name: 'Hapus catatan Booth nomor 2' }));
    expect(store.getState().threads[0]!.notes).toEqual([]);
  });

  it('are deleted only after a second yes', async () => {
    const { user, store } = await open({ turns: [finished] });
    await user.click(sidebar().getByRole('button', { name: 'Menu Orange peel' }));
    await user.click(screen.getByRole('button', { name: 'Hapus percakapan' }));
    expect(store.getState().threads).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Ya, hapus permanen' }));
    expect(store.getState().threads).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  describe('export', () => {
    const files: { name: string; blob: Blob }[] = [];
    beforeEach(() => {
      files.length = 0;
      let latest: Blob;
      Object.assign(URL, { createObjectURL: (blob: Blob) => ((latest = blob), 'blob:x'), revokeObjectURL: () => undefined });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        files.push({ name: this.download, blob: latest });
      });
    });

    it('gives a file as Markdown or JSON', async () => {
      const { user } = await open({ turns: [finished] });
      await user.click(sidebar().getByRole('button', { name: 'Menu Orange peel' }));
      await user.click(screen.getByRole('button', { name: 'Ekspor Markdown' }));
      await user.click(screen.getByRole('button', { name: 'Ekspor JSON' }));
      await waitFor(() => expect(files).toHaveLength(2));
      expect(files.map((file) => file.name.split('.').at(-1))).toEqual(['md', 'json']);
      expect(await files[0]!.blob.text()).toContain('Turunkan viskositas.');
    });
  });
});

describe('DEEP REVIEW', () => {
  const price = (values: object = {}) =>
    new ApiFailure({ code: 'DEEP_CONFIRMATION_REQUIRED', message: 'Setujui dulu.', retryable: false }, 409, {
      estimate: { maxUsd: 1.2, unpricedModels: [], steps: [{ step: 'claude.final', model: 'claude-opus-5-6', maxUsd: 0.5 }] },
      average: { costUsd: 0.31, runs: 4 },
      snapshot: spending({ dayUsd: 1, monthUsd: 10 }).snapshot,
      demo: false,
      ...values,
    });

  it('starts only after Diaz has seen what it may cost', async () => {
    const startRun = vi.fn(async () => streamOf([])).mockRejectedValueOnce(price());
    const { user } = await open({ api: { startRun }, settings: { mode: 'deep' } });
    await user.type(command(), 'Nilai rencana investasi');
    await user.click(send());
    const dialog = await screen.findByRole('dialog', { name: 'Jalankan DEEP REVIEW?' });
    for (const amount of ['US$1,20', 'US$0,31', 'US$4,00']) expect(dialog.textContent).toContain(amount);
    await user.click(within(dialog).getByRole('button', { name: 'Jalankan' }));
    await waitFor(() => expect(startRun).toHaveBeenLastCalledWith(expect.objectContaining({ deepConfirmed: true }), expect.anything()));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sends nothing when the question is closed', async () => {
    const startRun = vi.fn(async () => streamOf([])).mockRejectedValueOnce(price({ average: null }));
    const { user } = await open({ api: { startRun }, settings: { mode: 'deep' } });
    await user.type(command(), 'Nilai rencana');
    await user.click(send());
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Batal' }));
    expect(startRun).toHaveBeenCalledOnce();
    expect(command().value).toBe('Nilai rencana');
  });
});

describe('settings', () => {
  const show = async (tab: string, options?: Parameters<typeof renderRoom>[1], onSignedOut?: () => void) => {
    const room = await open(options, onSignedOut);
    await room.user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Pengaturan' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Pengaturan' }));
    await room.user.click(sheet.getByRole('tab', { name: tab }));
    return { ...room, sheet, settings: () => room.store.getState().settings };
  };

  it('open from the side panel at the right place', async () => {
    const { user } = await open();
    await user.click(sidebar().getByRole('button', { name: /^Biaya/ }));
    expect(screen.getByRole('tab', { name: 'Biaya', selected: true })).toBeTruthy();
  });

  it('give each agent its own standing instructions', async () => {
    const { user, sheet, settings } = await show('Agent');
    await user.type(sheet.getByRole('textbox', { name: 'Instruksi untuk Gemini' }), 'Selalu cek angka');
    expect(settings().instructions).toEqual({ claude: '', gemini: 'Selalu cek angka' });
    await user.click(sheet.getByRole('radio', { name: 'Tinggi' }));
    expect(settings().effort).toBe('high');
  });

  it('choose models with their price, and go back to the server default', async () => {
    const { user, sheet, settings } = await show('Model');
    const main = sheet.getByRole('combobox', { name: 'Claude, model utama' });
    expect(within(main).getAllByRole('option').every((option) => option.textContent!.startsWith('Claude'))).toBe(true);
    await user.selectOptions(main, 'claude-sonnet-5-6');
    expect(settings().models.claudeMain).toBe('claude-sonnet-5-6');
    expect(sheet.getByText(/US\$2,00 masuk dan US\$10,00 keluar/)).toBeTruthy();
    await user.selectOptions(main, 'claude-opus-5-6');
    expect(settings().models.claudeMain).toBeUndefined();
  });

  it('accept only token limits the server accepts', async () => {
    const { user, sheet, settings } = await show('Model');
    const limit = sheet.getByRole('textbox', { name: 'Maksimal token keluar Claude' });
    await user.type(limit, '500');
    expect(limit.getAttribute('aria-invalid')).toBe('true');
    expect(settings().maxOutputTokens.claude).toBeUndefined();
    await user.type(limit, '0');
    expect(settings().maxOutputTokens.claude).toBe(5_000);
  });

  it('lower the budget, but never above the limit of the server', async () => {
    const { user, sheet, settings } = await show('Biaya', { api: { readUsage: async () => spending({}) } });
    const limit = await sheet.findByRole('textbox', { name: 'Batas harian saya (USD)' });
    await user.type(limit, '2,5');
    expect(settings().limits.dailyUsd).toBe(2.5);
    await user.clear(limit);
    expect(settings().limits.dailyUsd).toBeUndefined();
    await user.type(limit, '9');
    expect(limit.getAttribute('aria-invalid')).toBe('true');
    expect(settings().limits.dailyUsd).toBeUndefined();
  });

  it('change the look at once', async () => {
    const { user, sheet } = await show('Umum');
    await user.click(sheet.getByRole('radio', { name: 'Terang' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.cookie).toContain('diaz_theme=light');
  });

  it('sign out through the server', async () => {
    const signOut = vi.fn(async () => new Response());
    const onSignedOut = vi.fn();
    const { user, sheet } = await show('Umum', { api: { signOut } }, onSignedOut);
    await user.click(sheet.getByRole('button', { name: 'Keluar' }));
    await waitFor(() => expect(onSignedOut).toHaveBeenCalled());
    expect(signOut).toHaveBeenCalledOnce();
  });

  it('offer no way out where nobody had to sign in', async () => {
    const { sheet } = await show('Umum', { config: { ...liveConfig(), demo: true, passcode: false } });
    expect(sheet.queryByRole('button', { name: 'Keluar' })).toBeNull();
  });
});

describe('things Diaz has to know', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('an expired session asks for the passcode right where the command is written', async () => {
    const startRun = vi.fn(async () => Promise.reject(new ApiFailure({ code: 'AUTH_REQUIRED', message: 'Sesi berakhir. Masuk lagi.', retryable: false }, 401)));
    const signIn = vi.fn(async () => new Response());
    const { user } = await open({ api: { startRun, signIn } });
    await user.type(command(), 'cek');
    await user.click(send());
    await user.type(await screen.findByLabelText('Kode akses'), 'kata-sandi');
    await user.click(screen.getByRole('button', { name: 'Masuk' }));
    expect(signIn).toHaveBeenCalledWith('kata-sandi');
    expect(command()).toBeTruthy();
  });

  it('spending close to the limit', async () => {
    const { store } = await open({ api: { readUsage: async () => spending({ dayUsd: 4.1, ratio: 0.82, level: 'warning' }) } });
    await settle(() => store.refreshUsage());
    expect(screen.getByText(/Biaya hari ini US\$4,10 dari batas US\$5,00/)).toBeTruthy();
  });

  it('history that cannot be kept', async () => {
    await open({ storageFails: true });
    expect(screen.getByText(/Percakapan ini hilang saat tab ditutup/)).toBeTruthy();
  });
});
