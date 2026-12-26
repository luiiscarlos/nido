/** Milliseconds in which most of what is left of the way is covered. */
const EASE = 70;

let on = false;
/** What is gliding, where it was left in the last frame and where it goes. */
let glide: { el: Element; at: number; to: number; then: number } | null = null;

export const setSmoothScroll = (next: boolean) => {
  on = next;
  if (!on) glide = null;
};

/** What the wheel would move from `el` up: it scrolls, and has not reached its end that way. */
const scroller = (el: Element | null, down: boolean): Element | null => {
  for (; el; el = el.parentElement) {
    const room = el.scrollHeight - el.clientHeight;
    // The glide may still be on its way to the end.
    const top = glide?.el === el ? glide.to : el.scrollTop;
    if (room > 0 && (down ? top < room - 1 : top > 0) && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return null;
};

const step = (now: number) => {
  if (!glide) return;
  const { el, at, to, then } = glide;
  // Moved by something else (the bar, the keyboard, a new list): that wins.
  if (!el.isConnected || Math.abs(el.scrollTop - at) > 2) return void (glide = null);
  // A frame is stamped when it starts, which can be before the wheel moved.
  const next = to + (at - to) * Math.exp(-Math.max(0, now - then) / EASE);
  const done = Math.abs(to - next) < 0.5;
  el.scrollTop = done ? to : next;
  glide = done ? null : { el, at: next, to, then: now };
  if (glide) requestAnimationFrame(step);
};

/** Glides instead of jumping. Only for the wheel of a mouse, which moves in whole notches: a touchpad is already smooth. */
export function smoothWheel(e: WheelEvent, from: Element | null) {
  const notches = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0;
  if (!on || e.defaultPrevented || e.ctrlKey || e.shiftKey || e.altKey || e.deltaX !== 0 || e.deltaMode !== 0 || notches === 0 || notches % 120 !== 0) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const el = scroller(from, e.deltaY > 0);
  if (!el) return;
  e.preventDefault();
  const gliding = glide?.el === el ? glide : null;
  const to = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, (gliding?.to ?? el.scrollTop) + e.deltaY));
  if (gliding) gliding.to = to;
  else {
    glide = { el, at: el.scrollTop, to, then: performance.now() };
    requestAnimationFrame(step);
  }
}

// On the window, after everyone else: a menu that holds the wheel has already said so.
window.addEventListener("wheel", (e) => smoothWheel(e, e.target instanceof Element ? e.target : null), { passive: false });
