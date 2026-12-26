/** How long after a wake every frame is drawn, and how often one is drawn while nothing happens (ms). */
const AWAKE_MS = 300;
const REST_MS = 500;

/** Says which frames are worth drawing: all of them for a moment after each change, then two a second, so that a change nobody told of still shows soon. */
export class Awake {
  /** A change that no frame has shown yet: the next one is due however long ago that was. */
  private asked = true;
  private woken = -Infinity;
  private drawn = -Infinity;

  /** Something changed. */
  wake(now: number): void {
    this.asked = true;
    this.woken = now;
  }

  /** Whether to draw the frame at `now`; the caller then does. */
  due(now: number): boolean {
    if (!this.asked && now - this.woken > AWAKE_MS && now - this.drawn < REST_MS) return false;
    this.asked = false;
    this.drawn = now;
    return true;
  }
}
