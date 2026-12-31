import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';
import { changed, listingOf, SECOND, SMALL, website } from './packSite';

const win = (page: Page) => page.locator('dialog.packs');
const row = (page: Page, id = 'small-pack') => win(page).locator(`[data-pack="${id}"]`);
const buttons = (page: Page, id?: string) => row(page, id).locator('button').allTextContents();
/** By what a screen reader says: it names the pack too. */
const button = (page: Page, label: string) => row(page).getByRole('button', { name: label === 'Cancel' ? 'Cancel the download of Small pack' : `${label} Small pack`, exact: true });
const words = (page: Page, id?: string) => row(page, id).getByRole('status');
const open = (page: Page) => page.getByRole('button', { name: 'Art packs…' }).click();
const kept = (page: Page) => page.evaluate(() => (window as any).__app.platform.appDataList('pack-'));
const message = (page: Page) => page.locator('.map-notice.shown .notice-text');
const keep = (page: Page, id: string, zip: Uint8Array) => page.evaluate(([id, zip]) => (window as any).__app.platform.appDataWrite(`pack-${id}.zip`, new Uint8Array(zip as number[])), [id, [...zip]] as const);

test('one click on Download brings the pack into the Library, and Remove asks first', async ({ page }) => {
  await website(page);
  await openApp(page);
  for (const t of ['ground', 'saved', 'object']) {
    await page.locator(`[data-tab-button="${t}"]`).click();
    await expect(page.getByRole('button', { name: 'Art packs…' })).toBeVisible();
  }
  await open(page);
  await expect(win(page).getByRole('heading', { level: 2 })).toHaveText('Art packs');
  await expect(row(page).getByRole('heading', { level: 3 })).toHaveText('Small pack');
  await expect(row(page)).toContainText('Four things to test with.');
  await expect(row(page)).toContainText('4 pieces, 2 maps, 1 room · 0.1 MB');
  await expect(win(page)).toContainText('Packs are kept on this computer and work without the internet.');
  await expect.poll(() => row(page).locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(320);
  expect([await buttons(page), await words(page).textContent()]).toEqual([['Download'], '']);
  await button(page, 'Download').click();
  await expect(words(page)).toHaveText('In your Library');
  expect(await buttons(page)).toEqual(['Remove']);
  await button(page, 'Remove').click();
  const ask = page.locator('dialog', { hasText: 'Remove Small pack?' });
  await expect(ask).toContainText('Its art, maps and rooms go from the Library. Your projects keep the pictures they use.');
  await expect(ask.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(words(page)).toHaveText('In your Library');
  await button(page, 'Remove').click();
  await ask.getByRole('button', { name: 'Remove' }).click();
  await expect(button(page, 'Download')).toBeVisible();
  expect(await kept(page)).toEqual([]);
  // With the window open its rows say it all.
  await expect(message(page)).toHaveCount(0);
});

test('each pack says how it stands and offers what helps', async ({ page }) => {
  const other = (id: string, more: object = {}) => changed((label) => Object.assign(label, { id, name: id, maps: [], rooms: [], ...more }));
  const site = await website(page), listed = (id: string, more: object = {}) => ({ ...listingOf(other(id)), ...more });
  site.list = [listed('old', { version: 2 }), listed('later', { needs: '99.0.0' }), listed('later-kept', { version: 2, needs: '99.0.0' }), listed('broken'), listed('busy')];
  await openApp(page);
  for (const id of ['old', 'later-kept', 'gone']) await keep(page, id, other(id));
  await keep(page, 'broken', SMALL.slice(0, 500));
  await page.reload();
  await openApp(page);
  await page.locator('dialog[open]').getByRole('button', { name: 'OK' }).click();
  await page.evaluate(() => { const { packs } = (window as any).__app, list = packs.store.list(); list.push({ id: 'busy', state: 'held', pack: null, size: 0 }); });
  await open(page);
  await expect(win(page).locator('[data-pack]')).toHaveCount(6);
  const all = await Promise.all(['old', 'later', 'later-kept', 'broken', 'busy', 'gone'].map(async (id) => [await words(page, id).textContent(), await buttons(page, id)]));
  expect(all).toEqual([
    ['A new version is here', ['Update', 'Remove']],
    ['Needs Map Maker 99.0.0 or newer', []],
    ['In your Library. The new version needs Map Maker 99.0.0 or newer.', ['Remove']],
    ["Its file can't be read", ['Download again', 'Remove']],
    ['Another program is using its file. Close Map Maker and start it again.', []],
    ['In your Library', ['Remove']],
  ]);
});

test('a download shows how far it is and can be cancelled', async ({ page }) => {
  const site = await website(page);
  site.on = async (_r, file) => file.endsWith('.zip') && new Promise(() => {});
  await openApp(page);
  await open(page);
  await button(page, 'Download').click();
  const bar = row(page).getByRole('progressbar');
  await expect(bar).toHaveAttribute('aria-valuenow', '0');
  await expect(bar).toHaveAttribute('aria-label', 'Download of Small pack');
  await expect(words(page)).toHaveText('Downloading…');
  // The keyboard stays in the row.
  await expect(button(page, 'Cancel')).toBeFocused();
  await page.evaluate(() => { const { packs } = (window as any).__app; packs.running.get('small-pack').progress = 0.42; packs.changed(); });
  await expect(bar).toHaveAttribute('aria-valuenow', '42');
  await expect(row(page)).toContainText('42 %');
  await expect(button(page, 'Cancel')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Download')).toBeFocused();
  await expect(words(page)).toHaveText('');
  expect(await kept(page)).toEqual([]);
});

const cors = { 'access-control-allow-origin': '*' };
for (const [what, answer, says] of [
  ['the website can’t be reached', (r) => r.abort(), "Map Maker can't reach the website. Check your internet connection, or try again later."],
  ['the website has a fault', (r) => r.fulfill({ status: 503, headers: cors, body: 'Not available' }), 'The website has a problem right now. Try again later.'],
  ['the file isn’t the one listed', (r) => r.fulfill({ headers: cors, contentType: 'text/html', body: '<!doctype html><title>Map Maker</title>' }), 'What came down is damaged. Nothing was changed. Try again.'],
] as [string, (r: import('@playwright/test').Route) => Promise<void>, string][]) {
  test(`when ${what}, the row says so and nothing is left behind`, async ({ page }) => {
    const site = await website(page);
    site.on = async (r, file) => file.endsWith('.zip') && (await answer(r), true);
    await openApp(page);
    await open(page);
    await button(page, 'Download').click();
    await expect(words(page)).toHaveText(says);
    expect([await buttons(page), await kept(page)]).toEqual([['Download'], []]);
    site.on = null;
    await button(page, 'Download').click();
    await expect(words(page)).toHaveText('In your Library');
  });
}

test('a fault of the website is not put on the connection', async ({ page }) => {
  const site = await website(page);
  site.on = async (r) => (await r.fulfill({ status: 503, headers: cors, body: 'Not available' }), true);
  await openApp(page);
  await open(page);
  await expect(win(page)).toContainText('The website has a problem right now. Try again later.');
  await expect(win(page)).not.toContainText('connection');
  await expect(win(page).getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('without the list the kept packs show, and Try again asks once more', async ({ page }) => {
  const site = await website(page);
  site.on = async (r) => (await r.abort(), true);
  await openApp(page);
  await open(page);
  await expect(win(page)).toContainText("Map Maker can't reach the website. Check your internet connection, or try again later.");
  await expect(win(page).locator('[data-pack]')).toHaveCount(0);
  site.on = null;
  await win(page).getByRole('button', { name: 'Try again' }).click();
  await expect(button(page, 'Download')).toBeVisible();
  await expect(win(page).getByRole('button', { name: 'Try again' })).toHaveCount(0);
  // The keyboard is still in the window.
  expect(await win(page).evaluate((d) => d.contains(document.activeElement))).toBe(true);
});

test('it says when it is looking, and when there is nothing', async ({ page }) => {
  const site = await website(page);
  let go = () => {};
  site.list = [];
  site.on = async () => { await new Promise<void>((done) => (go = done)); return false; };
  await openApp(page);
  await open(page);
  await expect(win(page)).toContainText('Looking for packs…');
  await expect.poll(() => site.asked.length).toBe(1);
  go();
  await expect(win(page)).toContainText('No packs yet.');
});

test('a download goes on when the window is shut, and a message says how it ended', async ({ page }) => {
  const site = await website(page);
  let go = () => {}, answer = false;
  site.on = async (r, file) => {
    if (!file.endsWith('.zip')) return false;
    await new Promise<void>((done) => (go = done));
    if (answer) await r.abort();
    return answer;
  };
  await openApp(page);
  await open(page);
  await button(page, 'Download').click();
  await expect.poll(() => site.asked.length).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await expect(win(page)).toHaveCount(0);
  await expect.poll(() => site.asked.some((u) => u.endsWith('.zip'))).toBe(true);
  go();
  await expect(message(page)).toHaveText('Small pack is in your Library.');
  // An update that breaks off is told too.
  site.zip = SECOND;
  answer = true;
  await open(page);
  await button(page, 'Update').click();
  await expect.poll(() => site.asked.filter((u) => u.endsWith('.zip')).length).toBe(2);
  await page.keyboard.press('Escape');
  go();
  await expect(message(page)).toHaveText("Map Maker can't reach the website. Check your internet connection, or try again later.");
});

test('a pack that can’t be removed says why', async ({ page }) => {
  await website(page);
  await openApp(page);
  await open(page);
  await button(page, 'Download').click();
  await expect(words(page)).toHaveText('In your Library');
  await page.evaluate(() => { (window as any).__app.platform.appDataDelete = () => Promise.reject(new Error('It is in use.')); });
  await button(page, 'Remove').click();
  await page.locator('dialog', { hasText: 'Remove Small pack?' }).getByRole('button', { name: 'Remove' }).click();
  const told = page.locator('dialog', { hasText: 'Could not remove the pack' });
  await expect(told).toContainText('It is in use.');
  await told.getByRole('button', { name: 'OK' }).click();
  await expect(words(page)).toHaveText('In your Library');
});

for (const size of ['normal', 'large'] as const) {
  test(`nothing is cut off in a small window with ${size} text`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    const site = await website(page);
    site.list = [1, 2, 3, 4, 5, 6].map((n) => listingOf(SMALL, { id: `pack-${n}`, name: `A pack with a rather long name ${n}`, needs: n % 2 ? '0.9.0' : '99.0.0', blurb: 'Gothic horror: a castle, a village under a curse, misty woods and more than a few graves, all from above.' }));
    await openApp(page);
    await page.evaluate((textSize) => (window as any).__settings.set({ textSize }), size);
    const foot = page.locator('.library-foot');
    expect(await foot.evaluate((f) => f.scrollWidth <= f.clientWidth && [...f.querySelectorAll('button')].every((b) => b.scrollWidth <= b.clientWidth))).toBe(true);
    await open(page);
    await expect(win(page).locator('[data-pack]')).toHaveCount(6);
    const box = (await win(page).boundingBox())!, done = (await win(page).getByRole('button', { name: 'Done' }).boundingBox())!;
    expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1024 && box.y + box.height <= 700).toBe(true);
    expect(done.y + done.height).toBeLessThanOrEqual(700);
    // Sideways everything fits; downwards the list scrolls.
    expect(await win(page).evaluate((d) => [...d.querySelectorAll<HTMLElement>('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline').map((e) => e.className || e.tagName))).toEqual([]);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    expect(await win(page).evaluate((d) => d.contains(document.activeElement))).toBe(true);
  });
}
