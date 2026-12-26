import { callsAbout, commandBox, expect, give, messages, test, unique, waitForResult } from './room.ts';

test('Stop ends the work at both providers, and it can go on later', async ({ page }) => {
  const command = unique('[pelan-sekali] Analisis lini painting.');
  await page.goto('/');
  await give(page, command);
  const { claude, gemini } = messages(page);
  await expect(claude).toContainText('orange peel di lini Anda');
  await page.getByRole('button', { name: 'Hentikan' }).click();

  await expect(claude).toContainText('Dihentikan');
  await expect(gemini).toContainText('Dihentikan');
  await expect
    .poll(async () => (await callsAbout(command)).filter((call) => call.step.endsWith('.analysis')).map((call) => call.aborted))
    .toEqual([true, true]);

  await page.getByRole('button', { name: 'Lanjutkan' }).click();
  await waitForResult(page);
  expect((await callsAbout(command)).filter((call) => call.step === 'brief')).toHaveLength(1);
});

test('when Gemini fails, no teamwork is claimed, and only Gemini is asked again', async ({ page }) => {
  const command = unique('[gemini-gagal-sekali] Analisis lini painting.');
  await page.goto('/');
  await give(page, command);
  await expect(page.getByRole('group', { name: 'Gemini gagal, jadi tidak ada kolaborasi' })).toContainText('Kunci API Gemini ditolak');
  await expect(messages(page).claude).toContainText('Viskositas terlalu tinggi');
  await expect(messages(page).final).toHaveCount(0);

  await page.getByRole('button', { name: 'Coba lagi Gemini' }).click();
  await waitForResult(page);
  const steps = (await callsAbout(command)).map((call) => call.step);
  expect(steps.filter((step) => step === 'claude.analysis')).toHaveLength(1);
  expect(steps.filter((step) => step === 'gemini.analysis')).toHaveLength(2);
});

test('when Claude fails, only the answer of Gemini is shown, as such', async ({ page }) => {
  await page.goto('/');
  await give(page, unique('[claude-gagal] Analisis lini painting.'));
  const notice = page.getByRole('group', { name: 'Claude gagal, jadi tidak ada kolaborasi' });
  await expect(notice).toContainText('Yang tampil hanya hasil Gemini, bukan jawaban gabungan.');
  await expect(messages(page).gemini).toContainText('Pandangan independen');
  await expect(messages(page).final).toHaveCount(0);
});

test('closing the page does not lose a command that is still being worked on', async ({ page }) => {
  const command = unique('[pelan-sekali] Analisis lini painting.');
  await page.goto('/');
  await give(page, command);
  await expect(messages(page).claude).toContainText('orange peel di lini Anda');
  await page.reload();
  await waitForResult(page);
  expect((await callsAbout(command)).map((call) => call.step).sort()).toEqual(['brief', 'claude.analysis', 'claude.final', 'gemini.analysis']);
});

test('a lost connection is picked up again by itself', async ({ page, context }) => {
  const command = unique('[pelan-sekali] Analisis lini painting.');
  await page.goto('/');
  await give(page, command);
  await expect(messages(page).claude).toContainText('orange peel di lini Anda');
  await context.setOffline(true);
  await page.waitForTimeout(500);
  await context.setOffline(false);
  await waitForResult(page);
  expect((await callsAbout(command)).filter((call) => call.step === 'claude.analysis')).toHaveLength(1);
});

test('a command given without internet is kept, and never sent twice behind the back of Diaz', async ({ page, context }) => {
  const command = unique('Analisis lini painting.');
  await page.goto('/');
  await expect(commandBox(page)).toBeVisible();
  await context.setOffline(true);
  await give(page, command);
  await expect(page.getByRole('status')).toContainText('Koneksi terputus, menyambung lagi');
  await context.setOffline(false);

  await expect(page.getByRole('group', { name: 'Perintah tidak dijalankan' })).toBeVisible();
  expect(await callsAbout(command)).toEqual([]);
  await page.getByRole('button', { name: 'Coba lagi' }).click();
  await waitForResult(page);
});
