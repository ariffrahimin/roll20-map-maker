import type { MapNote } from '../model/types';
import { h } from './dom';

/** How a note is listed: "12. Robbers' niche", or just "12.". */
export const noteHeading = (n: Pick<MapNote, 'number' | 'title'>): string => `${n.number}. ${n.title.trim()}`.trim();

const typed = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** All notes by number: each a heading and its text; under the name of their floor, if one is given. */
export function notesText(notes: MapNote[], floor?: string): { html: string; plain: string } {
  const each = [...notes].sort((a, b) => a.number - b.number).map((n) => ({ head: noteHeading(n), parts: n.text.trim().split(/\n\s*\n/).filter(Boolean) }));
  return {
    html: (floor === undefined ? '' : `<h2>${typed(floor)}</h2>`) + each.map(({ head, parts }) => `<h3>${typed(head)}</h3>${parts.map((p) => `<p>${typed(p.trim()).replace(/\n/g, '<br>')}</p>`).join('')}`).join(''),
    plain: (floor === undefined ? '' : `${floor.toUpperCase()}\n\n`) + each.map(({ head, parts }) => (parts.length ? `${head}\n${parts.map((p) => p.trim()).join('\n\n')}` : head)).join('\n\n'),
  };
}

/** The notes of several floors, each floor's under its name; those without any are left out. */
export function floorsNotes(floors: { floor: string; notes: MapNote[] }[]): { html: string; plain: string } {
  const all = floors.filter((f) => f.notes.length).map((f) => notesText(f.notes, f.floor));
  return { html: all.map((t) => t.html).join(''), plain: all.map((t) => t.plain).join('\n\n\n') };
}

/** Puts both on the clipboard; false when the system doesn't let it. */
export async function copyRich({ html, plain }: { html: string; plain: string }): Promise<boolean> {
  // An event that is asked for works in every web view the app runs in. It needs something selected, and in a window that is open.
  const was = document.activeElement as HTMLElement | null, open = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;
  const some = h('textarea', { value: ' ', ariaHidden: 'true', readOnly: true });
  some.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  let done = false;
  // Caught before anything else sees it: this isn't about what is picked on the map.
  const fill = (e: ClipboardEvent) => {
    e.stopImmediatePropagation();
    if (!e.clipboardData) return;
    e.preventDefault();
    e.clipboardData.setData('text/html', html);
    e.clipboardData.setData('text/plain', plain);
    done = true;
  };
  window.addEventListener('copy', fill, true);
  try {
    open.append(some);
    some.select();
    if (document.execCommand('copy') && done) return true;
  } catch {
    // The other way is left.
  } finally {
    window.removeEventListener('copy', fill, true);
    some.remove();
    was?.focus({ preventScroll: true });
  }
  try {
    const as = (type: string, s: string) => ({ [type]: new Blob([s], { type }) });
    await navigator.clipboard.write([new ClipboardItem({ ...as('text/html', html), ...as('text/plain', plain) })]);
    return true;
  } catch {
    return false;
  }
}

/** Copies the notes there are when it is pressed, and says whether it could. */
export function copyNotesButton(notes: () => { html: string; plain: string }): HTMLElement {
  const said = h('span.hint', { role: 'status' });
  let back = 0;
  const button = h('button', { type: 'button', dataset: { action: 'copy-notes' }, onclick: async () => {
    const ok = await copyRich(notes());
    clearTimeout(back);
    button.textContent = ok ? 'Copied' : 'Copy notes';
    said.textContent = ok ? '' : "The notes couldn't be copied";
    back = window.setTimeout(() => { button.textContent = 'Copy notes'; said.textContent = ''; }, 5000);
  } }, 'Copy notes');
  return h('div.copy-notes', {}, button, said);
}
