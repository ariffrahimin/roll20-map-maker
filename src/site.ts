/** The version of the editor that is part of the website; empty in the desktop app. In tests it is there under /editor/. */
export const EDITOR: string = import.meta.env.MODE === 'test' && typeof location !== 'undefined' && location.pathname.startsWith('/editor/') ? 'test' : __EDITOR_VERSION__;

/** The app's website. The desktop app may open addresses under it in the browser, and no others (src-tauri/capabilities/default.json). */
export const SITE = EDITOR ? `${location.origin}/` : 'https://map-maker-site.pages.dev/';

let leaving = false;
/** To the login page, in this page's place. Asked twice, it goes once. */
export function toLogin(): void {
  if (!leaving) location.replace(`${SITE}login/`);
  leaving = true;
}
