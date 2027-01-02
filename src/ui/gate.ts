import { CannotDraw } from '../render/drawing';
import { h } from './dom';
import { applyTheme, resolveTheme } from './theme';

/** Shows why the editor isn't there, in its place. */
export function gate(root: HTMLElement, words: string, help: HTMLElement): HTMLElement {
  // Before the editor is there, nobody has chosen its colours.
  if (!document.documentElement.dataset.theme) applyTheme(resolveTheme('system', window.matchMedia('(prefers-color-scheme: dark)').matches));
  const el = h('section.gate', {}, h('h1', {}, 'Cartogrim'), h('p', { role: 'status' }, words), help);
  root.replaceChildren(el);
  return el;
}

/** In place of an empty page when the editor broke before it was there. */
export function startFailed(root: HTMLElement, e: unknown): void {
  console.error(e);
  gate(root, `${e instanceof CannotDraw ? "Cartogrim can't draw right now." : 'Cartogrim could not start.'} Try again. If that doesn't help, close it and open it anew.`,
    h('button.primary', { type: 'button', onclick: () => location.reload() }, 'Try again'));
}
