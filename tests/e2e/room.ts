import { expect, test as base, type Page } from '@playwright/test';
import type { EmulatedCall } from '../emulator/provider-emulator.ts';
import { stepOf } from '../emulator/room.ts';
import { EMULATOR_URL } from './world.ts';

/** The browser logs every answer of 400 and above and every lost connection; the app handles both. */
const EXPECTED = /Failed to load resource: (the server responded with a status of 4\d\d|net::ERR_INTERNET_DISCONNECTED)/;

/** Every test also fails when the browser complains: something crashed or was blocked by the security policy. */
export const test = base.extend<{ complaints: string[] }>({
  complaints: [
    async ({ page }, use) => {
      const complaints: string[] = [];
      page.on('pageerror', (error) => complaints.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error' && !EXPECTED.test(message.text())) complaints.push(message.text());
      });
      await use(complaints);
      expect(complaints).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

let count = 0;
/** A command nobody else has given, so its calls can be found again at the emulator. */
export const unique = (text: string) => `${text} (uji ${process.pid}-${(count += 1)})`;

export const commandBox = (page: Page) => page.getByRole('textbox', { name: 'Perintah untuk tim' });

export async function give(page: Page, command: string): Promise<void> {
  await commandBox(page).fill(command);
  await page.getByRole('button', { name: 'Kirim' }).click();
}

export const messages = (page: Page) => ({
  claude: page.getByRole('group', { name: 'Claude, Chief Architect: Analisis strategis' }),
  gemini: page.getByRole('group', { name: 'Gemini, Independent Analyst: Analisis independen' }),
  proposal: page.getByRole('group', { name: 'Claude, Chief Architect: Proposal awal' }),
  critique: page.getByRole('group', { name: 'Gemini, Independent Analyst: Kritik atas proposal Claude' }),
  response: page.getByRole('group', { name: 'Claude, Chief Architect: Tanggapan atas kritik Gemini' }),
  final: page.getByRole('group', { name: 'Jawaban akhir', exact: true }),
  dissent: page.getByRole('group', { name: 'Perbedaan pendapat yang belum selesai' }),
});

export async function waitForResult(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Salin jawaban akhir' })).toBeVisible({ timeout: 15_000 });
}

/** What the providers received for a command, in the order it arrived. */
export async function callsAbout(command: string): Promise<(EmulatedCall & { step: string })[]> {
  const calls = (await (await fetch(`${EMULATOR_URL}/calls`)).json()) as EmulatedCall[];
  return calls.filter((call) => call.prompt.includes(command)).map((call) => ({ ...call, step: stepOf(call) }));
}

export async function openSettings(page: Page, tab: 'Agent' | 'Model' | 'Biaya' | 'Umum'): Promise<void> {
  await page.getByRole('banner').getByRole('button', { name: 'Pengaturan' }).click();
  await page.getByRole('tab', { name: tab }).click();
}
