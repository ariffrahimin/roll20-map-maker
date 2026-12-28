import type { Platform } from '../platform/types';
import { SITE } from '../site';
import { APP_VERSION } from '../updates/updateFlow';
import { messageDialog } from './dialogs';

export type WebPage = 'guide' | 'changelog' | 'report';

/** The report page is told the version and the system, which its form shows. Nothing else goes along. */
export function pageUrl(page: WebPage, version: string, isMac: boolean): string {
  const told = page === 'report' ? `?${new URLSearchParams({ version, system: isMac ? 'Mac' : 'Windows' })}` : '';
  return `${SITE}${page}/${told}`;
}

/** Opens the page in the GM's browser, or says the address to type there. */
export async function openPage(platform: Pick<Platform, 'isMac' | 'openWeb'>, page: WebPage): Promise<void> {
  try {
    await platform.openWeb(pageUrl(page, APP_VERSION, platform.isMac));
  } catch {
    await messageDialog("Couldn't open your browser", `Type this address in your browser: ${SITE.replace('https://', '')}${page}/`);
  }
}
