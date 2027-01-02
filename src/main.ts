import type { Platform } from './platform/types';
import { WebPlatform } from './platform/web';
import { openAccount } from './account/account';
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
if (EDITOR) void openAccount().then((account) => startShell(root, new WebPlatform(), account));
else void pickPlatform().then((p) => startShell(root, p));
