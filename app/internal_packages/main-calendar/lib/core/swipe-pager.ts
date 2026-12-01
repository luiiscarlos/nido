// Wheel distance that turns the page: one mouse-wheel notch (~100px) or a short trackpad swipe.
const SWIPE_THRESHOLD = 80;
// A pause this long ends the gesture, so trackpad inertia can't turn a second page.
const GESTURE_END_MS = 160;
const SWIPE_FOLLOW = 0.3;
const ENTER_OFFSET = 40;

export function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Turns wheel gestures into page turns (a month, a week): the targets follow the gesture a
 * little, a page turns once it passes the threshold, and the new page slides in. One page per
 * gesture. The page changes at once through `onPage`; the motion only accompanies it.
 */
export class SwipePager {
  _swipe = 0;
  _locked = false;
  _endTimer?: number;
  _enterDir = 0;
  _anims: Animation[] = [];

  constructor(
    private targets: () => HTMLElement[],
    private onPage: (dir: number) => void
  ) {}

  onWheel(delta: number) {
    window.clearTimeout(this._endTimer);
    this._endTimer = window.setTimeout(this._onGestureEnd, GESTURE_END_MS);
    if (this._locked) return;

    this._swipe += delta;
    if (Math.abs(this._swipe) < SWIPE_THRESHOLD) {
      this._setOffset(-this._swipe * SWIPE_FOLLOW);
      return;
    }
    this._locked = true;
    this._enterDir = Math.sign(this._swipe);
    this._swipe = 0;
    this.onPage(this._enterDir);
  }

  // Call once the new page is in the DOM, so the slide is visible from its first frame.
  enterIfPending() {
    if (!this._enterDir) return;
    this._animate(this._enterDir * ENTER_OFFSET, 0.4, 220);
    this._enterDir = 0;
  }

  dispose() {
    window.clearTimeout(this._endTimer);
    this._cancel();
  }

  _onGestureEnd = () => {
    if (!this._locked && this._swipe !== 0) {
      this._animate(-this._swipe * SWIPE_FOLLOW, 1, 150);
    }
    this._swipe = 0;
    this._locked = false;
  };

  _cancel() {
    this._anims.forEach((a) => a.cancel());
    this._anims = [];
  }

  _setOffset(x: number) {
    if (prefersReducedMotion()) return;
    this._cancel();
    this.targets().forEach((el) => (el.style.transform = `translateX(${x}px)`));
  }

  // Slides the targets from offset `x` back to rest.
  _animate(x: number, opacity: number, duration: number) {
    this._cancel();
    const els = this.targets();
    els.forEach((el) => (el.style.transform = ''));
    if (prefersReducedMotion()) return;
    this._anims = els.map((el) =>
      el.animate(
        [
          { transform: `translateX(${x}px)`, opacity },
          { transform: 'none', opacity: 1 },
        ],
        { duration, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
      )
    );
  }
}
