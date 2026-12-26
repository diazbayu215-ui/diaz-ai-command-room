import type { Page } from '@playwright/test';
import { commandBox, expect, give, openSettings, test, unique, waitForResult } from './room.ts';

/** What a finger needs, in CSS pixels. */
const TOUCH = 44;

/** Runs in the page: everything that sticks out sideways, and every control that is too small to tap. */
function survey(touch: number) {
  const visible = (element: Element) => {
    const box = element.getBoundingClientRect();
    return box.width > 1 && box.height > 1 && element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  };
  const name = (element: Element) =>
    `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 40)}"`;
  const scope = document.querySelector('dialog[open]') ?? document.body;
  const all = [...scope.querySelectorAll('*')].filter(visible);
  const edge = document.documentElement.clientWidth;
  const scrollsItself = (element: Element) => {
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      if (parent !== document.body && ['auto', 'scroll'].includes(getComputedStyle(parent).overflowX) && parent.scrollWidth > parent.clientWidth) return true;
    }
    return false;
  };
  const controls = [...scope.querySelectorAll('button, a[href], input, select, textarea, summary')]
    // Links inside a text follow the line. The days of the chart share the width of a phone; a finger can slide over them.
    .filter((element) => !(element.tagName === 'A' && element.closest('.md, p')) && !element.parentElement?.matches('.touch-pan-y'))
    // A choice is made by tapping anywhere on its label.
    .map((element) => (element.matches('[type=radio], [type=checkbox]') ? (element.closest('label') ?? element) : element))
    .filter(visible);
  return {
    pageIsWiderBy: Math.max(0, document.scrollingElement!.scrollWidth - edge),
    sticksOut: all.filter((element) => element.getBoundingClientRect().right > edge + 1 && !scrollsItself(element)).map(name),
    tooSmall: controls
      .map((element) => ({ element, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.height < touch - 0.5 || box.width < touch - 0.5)
      .map(({ element, box }) => `${name(element)} ${Math.round(box.width)}x${Math.round(box.height)}`),
  };
}

async function expectComfortable(page: Page, place: string): Promise<void> {
  // Sheets slide in; measure them where they come to rest.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((item) => item.effect?.getTiming().iterations === 1).map((item) => item.finished)));
  expect.soft(await page.evaluate(survey, TOUCH), place).toEqual({ pageIsWiderBy: 0, sticksOut: [], tooSmall: [] });
}

async function close(page: Page): Promise<void> {
  await page.getByRole('dialog').getByRole('button', { name: 'Tutup' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

test('the conversation fits the screen and every control can be tapped', async ({ page }) => {
  await page.goto('/');
  await expect(commandBox(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'One Command. Multiple Intelligence. One Result.' })).toBeInViewport();
  await expectComfortable(page, 'empty room');

  await give(page, unique('Analisis cara mengurangi defect orange peel.'));
  await waitForResult(page);
  await expectComfortable(page, 'finished TEAM');

  await page.getByRole('button', { name: 'Pemahaman tugas' }).click();
  const more = page.getByRole('button', { name: 'Tampilkan semua' });
  for (let left = await more.count(); left > 0; left -= 1) await more.first().click();
  await page.getByText('Rincian', { exact: true }).click();
  await expectComfortable(page, 'everything opened');
});

test('all sheets fit the screen and every control can be tapped', async ({ page }) => {
  await page.goto('/');
  await give(page, unique('@gemini Standar ketebalan cat?'));
  await expect(page.getByRole('button', { name: /^Salin jawaban/ })).toBeVisible();

  const drawer = page.getByRole('button', { name: 'Daftar percakapan' });
  if (await drawer.isVisible()) {
    await drawer.click();
    await expectComfortable(page, 'drawer');
    await close(page);
  }
  await page.getByRole('button', { name: 'Menu percakapan' }).click();
  await expectComfortable(page, 'conversation menu');
  await close(page);
  await page.getByRole('button', { name: /^Status koneksi/ }).click();
  await expectComfortable(page, 'connection status');
  await close(page);
  await page.getByRole('button', { name: /Ganti mode$/ }).click();
  await expectComfortable(page, 'mode');
  await close(page);
  for (const tab of ['Agent', 'Model', 'Biaya', 'Umum'] as const) {
    await openSettings(page, tab);
    await expectComfortable(page, `settings, ${tab}`);
    await close(page);
  }
});

test('the title of a sheet and its close button never scroll away', async ({ page }) => {
  await page.goto('/');
  await openSettings(page, 'Agent');
  const sheet = page.getByRole('dialog');
  for (const choice of await sheet.getByRole('radio').all()) {
    await choice.focus();
    await expect(sheet.getByRole('heading', { name: 'Pengaturan' })).toBeInViewport({ ratio: 1 });
  }
  await expect(sheet.getByRole('button', { name: 'Tutup' })).toBeInViewport({ ratio: 1 });
});
