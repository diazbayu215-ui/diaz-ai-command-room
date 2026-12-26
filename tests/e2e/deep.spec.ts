import { callsAbout, commandBox, expect, give, messages, test, unique, waitForResult } from './room.ts';

test('DEEP REVIEW shows its price first, then criticises and revises the proposal', async ({ page }) => {
  const command = unique('Nilai rencana mengganti spray gun manual dengan robot.');
  await page.goto('/');
  await give(page, `@deep ${command}`);

  const question = page.getByRole('dialog', { name: 'Jalankan DEEP REVIEW?' });
  await expect(question).toContainText('Paling mahal');
  await expect(question).toContainText(/US\$\d/);
  expect(await callsAbout(command)).toEqual([]);
  await question.getByRole('button', { name: 'Jalankan' }).click();
  await waitForResult(page);

  const { proposal, gemini, critique, response, final, dissent } = messages(page);
  await expect(proposal).toContainText('Strategi');
  await expect(gemini).toContainText('Pandangan independen');
  await expect(critique).toContainText('belum menghitung waktu flash-off');
  await expect(response).toContainText('Tidak diterima');
  await expect(final).toContainText('Langkah implementasi');
  await expect(dissent).toContainText('Yang perlu diputuskan');

  const calls = await callsAbout(command);
  expect(calls.slice(-3).map((call) => call.step)).toEqual(['gemini.critique', 'claude.response', 'claude.final']);
  expect(calls.filter((call) => call.step === 'gemini.critique')).toHaveLength(1);
});

test('closing the question sends nothing and keeps the command', async ({ page }) => {
  const command = unique('@deep Nilai rencana ini.');
  await page.goto('/');
  await give(page, command);
  await page.getByRole('dialog').getByRole('button', { name: 'Batal' }).click();
  await expect(commandBox(page)).toHaveValue(command);
  expect(await callsAbout(command)).toEqual([]);
});
