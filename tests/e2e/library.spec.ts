import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { pdfWith } from '../helpers/files.ts';
import { callsAbout, commandBox, expect, give, messages, openSettings, test, unique, waitForResult } from './room.ts';

test('pictures, PDF and text files reach both agents', async ({ page }) => {
  const command = unique('Baca lampiran ini.');
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles([
    { name: 'panel.png', mimeType: 'image/png', buffer: await readFile('public/icons/icon-192.png') },
    { name: 'laporan.pdf', mimeType: 'application/pdf', buffer: pdfWith('KODE BIRU 42') },
    { name: 'cacat.csv', mimeType: 'text/csv', buffer: Buffer.from('jam,cacat\n08.00,12\n') },
  ]);
  for (const name of ['panel.png', 'laporan.pdf', 'cacat.csv']) await expect(page.getByText(name)).toBeVisible();
  await give(page, command);
  await waitForResult(page);

  const analyses = (await callsAbout(command)).filter((call) => call.step.endsWith('.analysis'));
  expect(analyses).toHaveLength(2);
  for (const { agent, body, prompt } of analyses) {
    const sent = JSON.stringify(body);
    expect(sent, agent).toMatch(/"image\/(jpeg|png|webp)"/);
    expect(sent, agent).toContain('"application/pdf"');
    expect(prompt, agent).toContain('08.00,12');
  }
});

async function openMenu(page: Page) {
  await page.getByRole('button', { name: 'Menu percakapan' }).click();
  return page.getByRole('dialog', { name: 'Percakapan' });
}

test('a conversation can be renamed, given notes, exported and deleted', async ({ page }) => {
  await page.goto('/');
  await give(page, unique('Analisis lini painting.'));
  await waitForResult(page);

  const menu = await openMenu(page);
  await menu.getByLabel('Judul').fill('Orange peel lini 3');
  await menu.getByLabel('Catatan baru').fill('Target cacat di bawah 2%');
  await menu.getByRole('button', { name: 'Tambah' }).click();
  await expect(menu.getByText('Target cacat di bawah 2%')).toBeVisible();

  const save = async (name: string) => {
    const [download] = await Promise.all([page.waitForEvent('download'), menu.getByRole('button', { name }).click()]);
    return { name: download.suggestedFilename(), text: await readFile(await download.path(), 'utf8') };
  };
  const markdown = await save('Ekspor Markdown');
  expect(markdown.name).toMatch(/orange-peel-lini-3.*\.md$/);
  for (const part of ['Orange peel lini 3', 'Viskositas terlalu tinggi', 'Pandangan independen', 'Langkah implementasi']) expect(markdown.text).toContain(part);
  const json = await save('Ekspor JSON');
  expect(json.name).toMatch(/\.json$/);
  expect(JSON.parse(json.text)).toMatchObject({ thread: { title: 'Orange peel lini 3' } });
  await menu.getByRole('button', { name: 'Tutup' }).click();

  const next = unique('Lanjutkan rencananya.');
  await give(page, next);
  await expect(page.getByRole('button', { name: 'Salin jawaban akhir' })).toHaveCount(2);
  for (const call of (await callsAbout(next)).filter(({ step }) => step.endsWith('.analysis'))) expect(call.prompt).toContain('Target cacat di bawah 2%');

  await openMenu(page);
  await menu.getByRole('button', { name: 'Hapus percakapan' }).click();
  await menu.getByRole('button', { name: 'Ya, hapus permanen' }).click();
  await expect(page.getByRole('heading', { name: 'One Command. Multiple Intelligence. One Result.' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Daftar percakapan' }).click();
  await expect(page.getByRole('dialog').getByText('Belum ada percakapan.')).toBeVisible();
});

test('settings are kept and used: model, instructions, budget and theme', async ({ page }) => {
  await page.goto('/');
  await openSettings(page, 'Model');
  await page.getByLabel('Claude, model utama').selectOption({ label: 'Claude Sonnet 5.6' });
  await page.getByRole('tab', { name: 'Agent' }).click();
  await page.getByLabel('Instruksi untuk Gemini').fill('Selalu hitung ulang angka.');
  await page.getByRole('tab', { name: 'Umum' }).click();
  await page.getByText('Terang', { exact: true }).click();
  await page.getByRole('button', { name: 'Tutup' }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light');

  const command = unique('Analisis lini painting.');
  await give(page, command);
  await waitForResult(page);
  await expect(messages(page).claude).toContainText('Claude Sonnet 5.6');
  const calls = await callsAbout(command);
  expect(calls.find((call) => call.step === 'claude.analysis')!.model).toBe('claude-sonnet-5-6');
  expect(calls.find((call) => call.step === 'gemini.analysis')!.prompt).toContain('Selalu hitung ulang angka.');
  expect(calls.find((call) => call.step === 'claude.analysis')!.prompt).not.toContain('Selalu hitung ulang angka.');

  await openSettings(page, 'Biaya');
  await page.getByLabel(/batas harian/i).fill('0.01');
  await page.getByRole('button', { name: 'Tutup' }).click();
  const refused = unique('Analisis lini painting.');
  await give(page, refused);
  await expect(page.getByRole('group', { name: 'Perintah tidak dijalankan' })).toContainText('Batas harian US$0,01 sudah tercapai. Tidak ada yang dikirim ke AI.');
  expect(await callsAbout(refused)).toEqual([]);
});

test('answers can be copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await give(page, unique('Analisis lini painting.'));
  await waitForResult(page);
  await page.getByRole('button', { name: 'Salin jawaban akhir' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^Mulai dari dua hal[\s\S]*### Rekomendasi/);
  expect(copied).not.toContain('PERBEDAAN_PENDAPAT');
  await expect(commandBox(page)).toBeVisible();
});
