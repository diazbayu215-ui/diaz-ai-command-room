import { commandBox, test, expect } from './room.ts';
import { PASSCODE, SESSION_FILE } from './world.ts';

test('sign in once for all other tests', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Kode akses').fill(PASSCODE);
  await page.getByRole('button', { name: 'Masuk' }).click();
  await expect(commandBox(page)).toBeVisible();
  await page.context().storageState({ path: SESSION_FILE });
});
