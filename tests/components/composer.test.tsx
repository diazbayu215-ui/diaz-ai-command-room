// @vitest-environment jsdom
import { act as settle, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Composer } from '@/components/composer/composer';
import { ApiFailure } from '@/lib/client/api';
import { renderRoom, streamOf } from '@tests/helpers/room';
import { begin, done, finish, play, turnOf } from '@tests/helpers/runs';

const box = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Perintah untuk tim' });
const touchScreen = (coarse: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse') === coarse, addEventListener() {}, removeEventListener() {} }));

afterEach(() => vi.unstubAllGlobals());

const PRICE = new ApiFailure({ code: 'DEEP_CONFIRMATION_REQUIRED', message: 'Setujui dulu.', retryable: false }, 409, {
  estimate: { maxUsd: 1.2, unpricedModels: [], steps: [] },
  average: null,
  snapshot: { day: '2026-12-26', month: '2026-12', dayUsd: 0, monthUsd: 0, dayLimitUsd: 5, monthLimitUsd: 50, ratio: 0, level: 'ok', durable: true },
  demo: false,
});

describe('sending', () => {
  it('goes with Enter on a computer; Shift+Enter starts a new line', async () => {
    touchScreen(false);
    const startRun = vi.fn(async () => streamOf([]));
    const { user } = await renderRoom(<Composer />, { api: { startRun } });
    await user.type(box(), 'Baris satu{Shift>}{Enter}{/Shift}Baris dua{Enter}');
    await waitFor(() => expect(startRun).toHaveBeenCalledOnce());
    expect(startRun).toHaveBeenCalledWith(expect.objectContaining({ command: 'Baris satu\nBaris dua', mode: 'team' }), expect.anything());
    await waitFor(() => expect(box().value).toBe(''));
  });

  it('needs the button on a phone, where Enter is the only way to a new line', async () => {
    touchScreen(true);
    const startRun = vi.fn(async () => streamOf([]));
    const { user } = await renderRoom(<Composer />, { api: { startRun } });
    await user.type(box(), 'Satu{Enter}Dua');
    expect(startRun).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Kirim' }));
    await waitFor(() => expect(startRun).toHaveBeenCalledOnce());
  });

  it('has nothing to send for an empty command or a lonely mention', async () => {
    const { user } = await renderRoom(<Composer />);
    const send = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Kirim' });
    expect(send().disabled).toBe(true);
    await user.type(box(), '@deep ');
    expect(send().disabled).toBe(true);
    await user.type(box(), 'cek');
    expect(send().disabled).toBe(false);
  });

  it('keeps the text when Diaz says no to the price', async () => {
    const startRun = vi.fn(async () => Promise.reject(PRICE));
    const { store, user } = await renderRoom(<Composer />, { api: { startRun } });
    await user.type(box(), '@deep nilai rencana');
    await user.click(screen.getByRole('button', { name: 'Kirim' }));
    await waitFor(() => expect(store.getState().confirmation).not.toBeNull());
    settle(() => store.declineDeep());
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Kirim' }).disabled).toBe(false));
    expect(box().value).toBe('@deep nilai rencana');
  });

  it('turns into a stop button while the agents work', async () => {
    const turn = turnOf(play([done('brief'), begin('claude.analysis')]));
    const { api, user } = await renderRoom(<Composer />, { turns: [turn] });
    await user.click(screen.getByRole('button', { name: 'Hentikan' }));
    expect(api.stopRun).toHaveBeenCalledWith('run-1');
    expect(screen.queryByRole('button', { name: 'Kirim' })).toBeNull();
  });

  it('is a send button again once the work is done', async () => {
    await renderRoom(<Composer />, { turns: [turnOf(play([done('claude.final'), finish()]))] });
    expect(screen.getByRole('button', { name: 'Kirim' })).toBeTruthy();
  });
});

describe('mentions', () => {
  it('are suggested after @ and chosen with the keyboard', async () => {
    touchScreen(false);
    const { user } = await renderRoom(<Composer />);
    await user.type(box(), 'tolong @ge');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([expect.stringContaining('@gemini')]);
    await user.keyboard('{Enter}cek ini');
    expect(box().value).toBe('tolong @gemini cek ini');
    expect(screen.queryByRole('option')).toBeNull();
  });

  it('move with the arrow keys and disappear with Escape', async () => {
    const { user } = await renderRoom(<Composer />);
    await user.type(box(), '@');
    expect(screen.getAllByRole('option')).toHaveLength(4);
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('option', { selected: true }).textContent).toContain('@team');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('option')).toBeNull();
    expect(box().value).toBe('@');
  });

  it('show their mode before anything is sent', async () => {
    const { user } = await renderRoom(<Composer />);
    const mode = () => screen.getByRole('button', { name: /^Mode/ }).textContent;
    expect(mode()).toContain('TEAM');
    await user.type(box(), '@deep nilai');
    expect(mode()).toContain('DEEP REVIEW');
  });
});

describe('files', () => {
  it('are listed, can be removed, and problems are explained', async () => {
    const { user, container } = await renderRoom(<Composer />);
    const picker = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    await user.upload(picker, [new File(['suhu,24'], 'data.csv', { type: 'text/csv' }), new File(['PK'], 'data.xlsx')]);
    expect(await screen.findByText('data.csv')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Simpan dulu sebagai CSV atau PDF');
    await user.click(screen.getByRole('button', { name: 'Hapus data.csv' }));
    expect(screen.queryByText('data.csv')).toBeNull();
  });
});

describe('a draft', () => {
  it('is still there when the app is opened again', async () => {
    await renderRoom(<Composer />, { settings: { draft: 'Belum selesai' } });
    expect(box().value).toBe('Belum selesai');
  });
});
