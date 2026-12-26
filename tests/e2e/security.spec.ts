import { CLAUDE_KEY, GEMINI_KEY } from '../emulator/provider-emulator.ts';
import { commandBox, expect, give, messages, test, unique } from './room.ts';
import { DEMO_URL, LIVE_URL, PASSCODE, UNCONFIGURED_URL } from './world.ts';

const SECRETS = [CLAUDE_KEY, GEMINI_KEY, PASSCODE, 'hanya-untuk-uji-0123456789-abcdefghij'];

test.describe('without a session', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the room stays closed: every API route refuses, and a wrong passcode does not open it', async ({ page, request }) => {
    for (const path of ['/api/status', '/api/usage', '/api/runs?id=x']) expect((await request.get(path)).status(), path).toBe(401);
    expect((await request.post('/api/runs', { data: {}, headers: { origin: LIVE_URL } })).status()).toBe(401);

    await page.goto('/');
    await expect(commandBox(page)).toHaveCount(0);
    await page.getByLabel('Kode akses').fill('tebakan-salah');
    await page.getByRole('button', { name: 'Masuk' }).click();
    await expect(page.getByText('Kode akses salah.')).toBeVisible();
    await expect(commandBox(page)).toHaveCount(0);
  });

  test('the passcode can be read while typing it on a phone', async ({ page }) => {
    await page.goto('/');
    const field = page.getByLabel('Kode akses');
    await field.pressSequentially('kode');
    await expect(field).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Lihat kode' }).tap();
    await expect(field).toHaveAttribute('type', 'text');
    // The keyboard stays open and typing goes on where it was.
    await page.keyboard.type(PASSCODE.slice('kode'.length));
    await expect(field).toHaveValue(PASSCODE);
    await page.getByRole('button', { name: 'Sembunyikan kode' }).tap();
    await expect(field).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Masuk' }).tap();
    await expect(commandBox(page)).toBeVisible();
  });

  test('keys without a passcode open nothing', async ({ page, request }) => {
    await page.goto(UNCONFIGURED_URL);
    await expect(page.getByText('APP_PASSCODE').first()).toBeVisible();
    await expect(commandBox(page)).toHaveCount(0);
    expect((await request.get(`${UNCONFIGURED_URL}/api/status`)).status()).toBe(503);
  });

  test('without keys the room is a DEMO and says so everywhere', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(DEMO_URL);
    const banner = page.getByText('DEMO. Semua jawaban contoh, bukan dari AI.');
    await expect(banner).toBeVisible();
    // One line on the smallest phone too: the space belongs to the conversation.
    expect((await banner.boundingBox())!.height).toBeLessThan(40);
    await give(page, unique('Analisis lini painting.'));
    const { claude, gemini, final, dissent } = messages(page);
    for (const message of [claude, gemini, final, dissent]) await expect(message).toContainText('[DEMO]', { timeout: 15_000 });
    await expect(final).not.toContainText('Disusun Claude dari');
  });
});

test('no secret reaches the browser', async ({ page }) => {
  const received: string[] = [];
  const reading: Promise<void>[] = [];
  page.on('response', (response) => {
    if (/javascript|html|json|x-component/.test(response.headers()['content-type'] ?? '')) {
      reading.push(response.text().then((text) => void received.push(text), () => undefined));
    }
  });
  await page.goto('/');
  await expect(commandBox(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Status koneksi. Claude terhubung, Gemini terhubung' })).toBeVisible();
  await Promise.all(reading);
  expect(received.length).toBeGreaterThan(5);
  const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
  for (const secret of SECRETS) expect([...received, stored].some((text) => text.includes(secret))).toBe(false);
  // The session itself is out of reach for scripts.
  expect(stored).not.toContain('diaz_session');
});

test('other websites can neither send commands nor frame the room', async ({ page, request }) => {
  await page.goto('/');
  const answer = await request.post('/api/runs', { data: {}, headers: { origin: 'https://contoh-jahat.example' } });
  expect(answer.status()).toBe(403);
  const headers = (await request.get('/')).headers();
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['content-security-policy']).toMatch(/default-src 'self'.*script-src 'self' 'nonce-[\w+/=]+' 'strict-dynamic'.*frame-ancestors 'none'/);
  expect(headers['x-powered-by']).toBeUndefined();
});

test('code inside a command or an answer is only text', async ({ page }) => {
  await page.goto('/');
  await give(page, unique('@claude <img src=x onerror="document.title=1"> **tebal** <script>document.title=2</script>'));
  await expect(page.getByRole('button', { name: /^Salin jawaban/ })).toBeVisible();
  await expect(page).toHaveTitle('DIAZ AI COMMAND ROOM');
  await expect(page.locator('main img')).toHaveCount(0);
});
