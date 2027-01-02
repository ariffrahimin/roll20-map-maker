import type { Platform } from './platform/types';
import { WebPlatform } from './platform/web';
import { openAccount } from './account/start';
import { EDITOR } from './site';
import { startFailed } from './ui/gate';
import { startShell } from './ui/shell';
import './ui/fonts';
import './ui/styles.css';

async function pickPlatform(): Promise<Platform> {
  if ('__TAURI_INTERNALS__' in window) {
    const { TauriPlatform } = await import('./platform/tauri');
    return new TauriPlatform();
  }
  return new WebPlatform();
}

const root = document.getElementById('app')!;
async function start(): Promise<void> {
  if (!EDITOR) return void (await startShell(root, await pickPlatform()));
  const account = await openAccount(root);
  if (account) await startShell(root, account.platform, account);
}
start().catch((e) => startFailed(root, e));
