// Nido: a mouse-wheel notch glides instead of jumping. Each notch moves a target and the
// scroll eases toward it frame by frame; notches during the glide extend it. Trackpads send
// small or fractional deltas and keep native scrolling, which already has momentum.
// Off with `AppEnv.config.set('core.workspace.inertialScroll', false)`.

const EASE = 0.18; // share of the remaining distance covered each frame
const LINE_HEIGHT = 40; // pixels per line when the wheel reports lines

let scroller: HTMLElement | null = null;
let position = 0;
let target = 0;
let frame = 0;

function step() {
  position += (target - position) * EASE;
  if (Math.abs(target - position) < 0.5) position = target;
  scroller.scrollTop = position;
  frame = position === target ? 0 : requestAnimationFrame(step);
}

export function onInertialWheel(e: WheelEvent) {
  if (e.defaultPrevented || e.ctrlKey || e.shiftKey || e.deltaX) return;
  if (AppEnv.config.get('core.workspace.inertialScroll') === false) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const delta = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * LINE_HEIGHT : e.deltaY;
  if (Math.abs(delta) < 50 || !Number.isInteger(delta)) return;

  const el = (e.target as HTMLElement).closest?.('.scroll-region-content') as HTMLElement;
  if (!el || el.scrollHeight <= el.clientHeight) return;

  e.preventDefault();
  // A new glide starts from where the scroll is now (the scrollbar may have been dragged).
  if (el !== scroller || !frame) {
    scroller = el;
    position = target = el.scrollTop;
  }
  target = Math.max(0, Math.min(target + delta, el.scrollHeight - el.clientHeight));
  if (!frame) frame = requestAnimationFrame(step);
}
