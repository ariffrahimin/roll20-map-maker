/**
 * Watches what is pressed in `el`, with the mouse, a finger or Space. The function it gives back resolves once nothing is:
 * a button that another takes the place of between its press and its release gets no click.
 */
export function watchPresses(el: HTMLElement): () => Promise<void> {
  let over = Promise.resolve();
  const begin = () => {
    over = new Promise((done) => {
      const gone = new AbortController();
      // The click comes right after these. A menu of the browser's own, a drag or another window can swallow the release.
      for (const end of ['pointerup', 'pointercancel', 'keyup', 'contextmenu', 'dragend', 'blur']) {
        window.addEventListener(end, () => { gone.abort(); setTimeout(done); }, { capture: true, signal: gone.signal });
      }
    });
  };
  el.addEventListener('pointerdown', begin, true);
  // At the window, where the keys of a start screen end (see onlyStartKeys, which comes after this).
  window.addEventListener('keydown', (e) => { if (e.key === ' ' && !e.repeat && el.contains(e.target as Node)) begin(); }, true);
  return () => over;
}
