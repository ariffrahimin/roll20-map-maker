import { expect, test, type Page } from '@playwright/test';
import { movedTwin } from '../movedTwin';
import { decodePng, openApp } from './helpers';

const PPG = 35;

/** The exported picture of a finished map or, with `twin`, of the same map moved 3 right and 2 down inside a larger one. */
async function picture(page: Page, id: string, twin: string | null) {
  const base64 = await page.evaluate(async ([id, twin, ppg]) => {
    const w = window as any;
    let doc = w.__templates.TEMPLATES.find((t: any) => t.id === id).build();
    if (twin) doc = (0, eval)(`(${twin})`)(doc, 3, 2, doc.width + 7, doc.height + 5);
    w.__app.setDoc(doc);
    const { data } = await w.__export.prepareExport(w.__app, { kind: 'image', ppg, format: 'png' });
    let s = '';
    for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
    return btoa(s);
  }, [id, twin, PPG] as const);
  return decodePng(Buffer.from(base64, 'base64'));
}

// Between them: a river, soft and ragged ground, woods, a cave in solid rock, stone and wooden walls, and roofs.
for (const id of ['alder-bridge', 'glimmer-cave', 'sunken-crypt', 'millbrook', 'greywatch-keep']) {
  test(`${id} looks the same with squares added all round`, async ({ page }) => {
    await openApp(page);
    const a = await picture(page, id, null), b = await picture(page, id, movedTwin.toString());
    expect([b.width - a.width, b.height - a.height]).toEqual([7 * PPG, 5 * PPG]);
    const edge = 3 * PPG;
    let differ = 0, all = 0;
    for (let y = edge; y < a.height - edge; y++) for (let x = edge; x < a.width - edge; x++) {
      const i = (y * a.width + x) * 4, j = ((y + 2 * PPG) * b.width + x + 3 * PPG) * 4;
      all++;
      if ([0, 1, 2, 3].some((c) => Math.abs(a.data[i + c] - b.data[j + c]) > 3)) differ++;
    }
    console.log(`${id}: ${differ} of ${all} pixels differ`);
    expect(differ / all).toBeLessThan(0.001);
  });
}
