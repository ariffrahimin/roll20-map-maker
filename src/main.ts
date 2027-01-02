import type { Platform } from './platform/types';
import { WebPlatform } from './platform/web';
import { openAccount } from './account/start';
import { EDITOR } from './site';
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
if (EDITOR) void openAccount(root).then((account) => account && startShell(root, account.platform, account));
else void pickPlatform().then((p) => startShell(root, p));
