import type { Platform } from './platform/types';
import { WebPlatform } from './platform/web';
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

void pickPlatform().then((p) => startShell(document.getElementById('app')!, p));
