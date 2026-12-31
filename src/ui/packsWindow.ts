import type { App } from '../app';
import type { PackRow } from '../packs/artPacks';
import { actionGuard, confirmDialog } from './dialogs';
import { h } from './dom';

/** Whether the window is open: how a download ended is then in its row. */
let open = false;

const some = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const megabytes = (bytes: number) => `${Math.max(0.1, bytes / 1e6).toFixed(1)} MB`;

/** What a row says about its pack besides what is in it. */
function wordsFor(r: PackRow): string {
  if (r.state === 'downloading') return 'Downloading…';
  if (r.problem) return r.problem;
  switch (r.state) {
    case 'installed': return r.needs ? `In your Library. The new version needs Map Maker ${r.needs} or newer.` : 'In your Library';
    case 'outdated': return 'A new version is here';
    case 'needsNewer': return r.needs ? `Needs Map Maker ${r.needs} or newer` : 'Needs a newer Map Maker';
    case 'damaged': return "Its file can't be read";
    case 'held': return 'Another program is using its file. Close Map Maker and start it again.';
    default: return '';
  }
}

/** Opens the Art packs window: what the website has and what is on this computer. Opening it asks the website for its list. */
export function openPacksWindow(app: App): void {
  if (open) return;
  open = true;
  const { packs } = app, guard = actionGuard();
  let looking = false;

  const look = async () => {
    looking = true;
    sync();
    await packs.look();
    looking = false;
    sync();
  };
  const download = async (id: string, name: string) => {
    const end = await packs.download(id);
    if (open || end === 'cancelled') return;
    app.notify(end === 'done' ? `${name} is in your Library.` : packs.rows().find((r) => r.id === id)?.problem ?? `${name} couldn't be downloaded.`);
  };
  const remove = (r: PackRow) => guard('Could not remove the pack', async () => {
    if (await confirmDialog(`Remove ${r.name}?`, 'Its art, maps and rooms go from the Library. Your projects keep the pictures they use.', 'Remove')) await packs.remove(r.id);
  });

  const buttonsOf = (r: PackRow): HTMLButtonElement[] => {
    // With several packs there are several of each button: a screen reader says which pack it is for.
    const button = (label: string, onclick: () => void, primary = false, says = `${label} ${r.name}`) => h(primary ? 'button.primary' : 'button', { type: 'button', onclick, 'aria-label': says }, label);
    if (r.state === 'downloading') return [button('Cancel', () => packs.cancel(r.id), false, `Cancel the download of ${r.name}`)];
    const get = { available: 'Download', outdated: 'Update', damaged: 'Download again', needsNewer: '', installed: '', held: '' }[r.state];
    return [...(get ? [button(get, () => void download(r.id, r.name), true)] : []), ...(r.kept && r.state !== 'held' ? [button('Remove', () => void remove(r)())] : [])];
  };

  /** The rows by pack. Only what changed in one is made anew: the keyboard stays where it is while a download goes on. */
  const shown = new Map<string, { el: HTMLElement; sync(r: PackRow): void }>();
  function rowOf(first: PackRow) {
    const about = h('div.pack-about', {}), says = h('p.pack-says', { role: 'status' }), actions = h('div.pack-buttons', {});
    const fill = h('span', {}), percent = h('span.pack-percent', { 'aria-hidden': 'true' });
    const bar = h('div.pack-bar', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': `Download of ${first.name}` }, fill);
    const progress = h('div.pack-progress', {}, bar, percent);
    const el = h('section.pack', { dataset: { pack: first.id } });
    let was = '', wasAbout = '';
    const sync = (r: PackRow) => {
      const facts = [r.name, r.blurb, r.pieces, r.maps, r.rooms, r.size, r.picture].join('|');
      if (facts !== wasAbout) {
        wasAbout = facts;
        about.replaceChildren(h('h3', {}, r.name), ...(r.blurb ? [h('p', {}, r.blurb)] : []),
          ...(r.pieces ? [h('p.pack-facts', {}, `${[some(r.pieces, 'piece'), r.maps && some(r.maps, 'map'), r.rooms && some(r.rooms, 'room')].filter(Boolean).join(', ')} · ${megabytes(r.size)}`)] : []));
        el.replaceChildren(r.picture ? h('img', { src: r.picture, alt: '', draggable: false, decoding: 'async' }) : h('span.no-picture', {}), about, actions, says, progress);
      }
      const words = wordsFor(r), now = [r.state, r.kept, words].join('|');
      const at = Math.round(r.progress * 100);
      progress.hidden = r.state !== 'downloading';
      bar.setAttribute('aria-valuenow', String(at));
      fill.style.width = `${at}%`;
      percent.textContent = `${at} %`;
      if (now === was) return;
      was = now;
      if (says.textContent !== words) says.textContent = words;
      says.classList.toggle('good', !r.problem && (r.state === 'installed' || r.state === 'outdated'));
      says.classList.toggle('bad', !!r.problem || r.state === 'damaged' || r.state === 'held');
      const held = actions.contains(document.activeElement), next = buttonsOf(r);
      actions.replaceChildren(...next);
      if (held) (next[0] ?? done).focus();
    };
    sync(first);
    return { el, sync };
  }

  const note = h('p', { role: 'status' }), again = h('button', { type: 'button', onclick: () => { done.focus(); void look(); } }, 'Try again');
  const top = h('div.packs-note', {}, note, again), list = h('div.packs-list', {});
  function sync(): void {
    const rows = packs.rows(), words = looking ? (packs.listed ? '' : 'Looking for packs…') : packs.listProblem ?? (rows.length ? '' : 'No packs yet.');
    if (note.textContent !== words) note.textContent = words;
    top.hidden = !words;
    again.hidden = looking || !packs.listProblem;
    for (const id of [...shown.keys()]) if (!rows.some((r) => r.id === id)) shown.delete(id);
    const els = rows.map((r) => {
      const had = shown.get(r.id);
      if (had) had.sync(r);
      else shown.set(r.id, rowOf(r));
      return shown.get(r.id)!.el;
    });
    if (els.length !== list.children.length || els.some((e, i) => e !== list.children[i])) list.replaceChildren(...els);
    if (dlg.open && !document.querySelector('dialog[open] ~ dialog[open]') && !dlg.contains(document.activeElement)) done.focus();
  }

  const done = h('button', { type: 'button', onclick: () => close() }, 'Done');
  const dlg = h('dialog.modal.packs', { 'aria-label': 'Art packs' }, h('h2', {}, 'Art packs'), h('div.packs-body', {}, top, list),
    h('div.packs-foot', {}, h('p.hint', {}, 'Packs are kept on this computer and work without the internet.'), done));
  const stop = packs.onChange(sync);
  const close = () => {
    if (!open) return;
    open = false;
    stop();
    dlg.close();
    dlg.remove();
  };
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  dlg.addEventListener('close', close);
  dlg.addEventListener('keydown', (e) => {
    // A key still held from Download must not press the Cancel that takes its place.
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
    e.stopPropagation();
  });
  document.body.append(dlg);
  dlg.showModal();
  done.focus();
  void look();
}
