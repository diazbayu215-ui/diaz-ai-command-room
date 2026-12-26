import { callsAbout, commandBox, expect, give, messages, test, unique, waitForResult } from './room.ts';

test('one command reaches both AIs, and Claude merges their answers', async ({ page }) => {
  const command = unique('Analisis cara meningkatkan efisiensi painting dan mengurangi orange peel.');
  await page.goto('/');
  await give(page, command);
  await waitForResult(page);

  const { claude, gemini, final, dissent } = messages(page);
  await expect(claude).toContainText('Viskositas terlalu tinggi');
  await expect(claude).toContainText('Claude Opus 5.6');
  await expect(gemini).toContainText('Pandangan independen');
  await expect(gemini).toContainText('Gemini Helium');
  await expect(final).toContainText('Disusun Claude dari analisis Claude dan Gemini');
  for (const part of ['Fakta', 'Asumsi', 'Langkah implementasi', 'Rekomendasi']) await expect(final.getByRole('heading', { name: part })).toBeVisible();
  await expect(final).not.toContainText('PERBEDAAN_PENDAPAT');
  await expect(dissent).toContainText('Tekanan udara spray gun');

  const calls = await callsAbout(command);
  expect(calls.map(({ agent, step }) => `${agent} ${step}`).sort()).toEqual(['claude brief', 'claude claude.analysis', 'claude claude.final', 'gemini gemini.analysis']);
  const merge = calls.find((call) => call.step === 'claude.final')!;
  expect(merge.prompt).toContain('Viskositas terlalu tinggi');
  expect(merge.prompt).toContain('Suhu booth');
});

test('the conversation is still there after closing the page, and both agents remember it', async ({ page }) => {
  await page.goto('/');
  await give(page, unique('Lini painting kami memakai robot KR-16.'));
  await waitForResult(page);

  await page.reload();
  await expect(messages(page).final).toContainText('Mulai dari dua hal');
  const followUp = unique('Berapa jarak spray yang tepat?');
  await give(page, followUp);
  await expect(page.getByRole('button', { name: 'Salin jawaban akhir' })).toHaveCount(2);

  const analyses = (await callsAbout(followUp)).filter((call) => call.step.endsWith('.analysis'));
  expect(analyses.map((call) => call.agent).sort()).toEqual(['claude', 'gemini']);
  for (const { prompt } of analyses) expect(prompt).toContain('robot KR-16');
});

test('a mention sends the command to one agent only', async ({ page }) => {
  const command = unique('Standar ketebalan cat?');
  await page.goto('/');
  await commandBox(page).pressSequentially('@gem');
  await page.getByRole('option', { name: /@gemini/ }).click();
  await commandBox(page).pressSequentially(command);
  await page.getByRole('button', { name: 'Kirim' }).click();

  const answer = page.getByRole('group', { name: 'Gemini, Independent Analyst: Jawaban' });
  await expect(answer.getByRole('link', { name: 'ISO 2808' })).toHaveAttribute('href', 'https://www.iso.org/standard/70188.html');
  // Google asks for its search suggestions to be shown; they run in a frame without scripts.
  await expect(answer.frameLocator('iframe').getByRole('link', { name: 'standar ketebalan lapisan cat' })).toBeVisible();
  expect((await callsAbout(command)).map((call) => call.agent)).toEqual(['gemini']);
});
