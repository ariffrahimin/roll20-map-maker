import { expect, test } from '@playwright/test';
import { openApp } from './helpers';

test("the browser keeps, lists and deletes the app's own files", async ({ page }) => {
  await openApp(page);
  const seen = await page.evaluate(async () => {
    const p = (window as any).__app.platform, one = new Uint8Array([1]);
    await p.appDataWrite('room-1', one);
    await p.appDataWrite('other', one);
    const before = await p.appDataList('room-');
    await p.appDataDelete('room-1');
    await p.appDataDelete('room-1');
    return { before, after: await p.appDataList('room-'), other: (await p.appDataRead('other'))?.length };
  });
  expect(seen).toEqual({ before: ['room-1'], after: [], other: 1 });
});
