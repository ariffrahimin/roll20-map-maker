import { expect, test, type Page } from '@playwright/test';
import { openApp, pixelAtGrid, pushForest, resetView, type RGB } from './helpers';

type Inst = { key: string; asset: string; pos: { x: number; y: number } };
const instances = (page: Page, id: string): Promise<Inst[]> =>
  page.evaluate((id) => (window as any).__app.renderer.scatter.instancesOf(id), id);

async function clearScatter(page: Page): Promise<void> {
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.doc.scatter = [];
    app.refresh();
  });
}

const close = (a: RGB, b: RGB, tol: number) => Math.abs(a.r - b.r) <= tol && Math.abs(a.g - b.g) <= tol && Math.abs(a.b - b.b) <= tol;

async function setup(page: Page): Promise<void> {
  await openApp(page);
  await page.evaluate(() => {
    const app = (window as any).__app;
    app.setDoc((window as any).__mapDoc.createMap({ width: 10, height: 10 }));
    app.renderer.setGridVisible(false);
  });
  await resetView(page);
}

test('a scatter area draws its props', async ({ page }) => {
  await setup(page);
  await pushForest(page, 'a1', 2, 2, 8, 8);
  const inst = await instances(page, 'a1');
  expect(inst.length).toBeGreaterThan(0);
  const p = inst[0].pos;
  const withProps = await pixelAtGrid(page, p.x, p.y);
  await clearScatter(page);
  const bare = await pixelAtGrid(page, p.x, p.y);
  expect(close(withProps, bare, 0)).toBe(false);
});

test('area props draw below hand-placed props', async ({ page }) => {
  await setup(page);
  await pushForest(page, 'a1', 2, 2, 8, 8);
  const tree = (await instances(page, 'a1')).find((i) => i.asset === 'starter:tree')!;
  expect(tree).toBeTruthy();
  const { x, y } = tree.pos;
  await page.evaluate(([x, y]) => {
    const app = (window as any).__app;
    app.doc.objects.push({ id: 'crate', asset: 'starter:crate', pos: { x, y }, rotation: 0, scale: 1, flipX: false, z: 0 });
    app.refresh();
    return app.renderer.settled();
  }, [x, y]);
  const onTree = await pixelAtGrid(page, x, y);
  await clearScatter(page);
  const onGround = await pixelAtGrid(page, x, y);
  expect(close(onTree, onGround, 6), `${JSON.stringify(onTree)} vs ${JSON.stringify(onGround)}`).toBe(true);
});

test('a selected area is outlined', async ({ page }) => {
  await setup(page);
  await pushForest(page, 'a1', 2, 2, 8, 8);
  await page.evaluate(() => (window as any).__app.select(['a1']));
  const c = await pixelAtGrid(page, 4.5, 2.0);
  expect(c.b > c.r + 40, JSON.stringify(c)).toBe(true);
});
