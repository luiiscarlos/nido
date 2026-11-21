// Nido: the app's one tooltip. Every `title` attribute in the window is turned into `data-tip`
// the first time the pointer or keyboard reaches its element, so the native Windows tooltip
// can never show (restoring the title when the tooltip hides would bring it back after a
// click). Only controls keep a tip (buttons, links, the thread's status icons); a `title` on
// anything else, like the mail's own iframe or a truncated name, is just dropped.

const SHOW_DELAY_MS = 450;
const GAP = 8;
const SELECTOR = '[title],[data-tip]';
const CONTROL = 'button,[role=button],a[href],.btn,.thread-icon,.mail-important-icon';

let tipEl: HTMLDivElement | null = null;
let owner: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
// The control the user just pressed: its tooltip stays away until the pointer leaves it.
let pressed: HTMLElement | null = null;

function hide() {
  if (timer) clearTimeout(timer);
  timer = null;
  tipEl?.remove();
  tipEl = null;
  owner?.removeAttribute('aria-describedby');
  owner = null;
}

// Moves the title of the nearest titled ancestor-or-self to data-tip; returns that element
// when it is a control with a tip.
function adopt(target: EventTarget | null): HTMLElement | null {
  const el = (target as Element | null)?.closest?.(SELECTOR) as HTMLElement | null;
  if (!el) return null;
  const title = el.getAttribute('title');
  if (title !== null) {
    el.removeAttribute('title');
    if (el.matches(CONTROL) && title.trim()) {
      el.setAttribute('data-tip', title.trim());
      if (!el.hasAttribute('aria-label') && !el.textContent?.trim()) {
        el.setAttribute('aria-label', title.trim());
      }
    }
  }
  return el.getAttribute('data-tip') ? el : null;
}

function show(el: HTMLElement) {
  tipEl = document.createElement('div');
  tipEl.className = 'nido-tooltip';
  tipEl.id = 'nido-tooltip';
  tipEl.setAttribute('role', 'tooltip');
  tipEl.textContent = el.getAttribute('data-tip');
  document.body.appendChild(tipEl);
  el.setAttribute('aria-describedby', tipEl.id);

  const r = el.getBoundingClientRect();
  const { width, height } = tipEl.getBoundingClientRect();
  let left: number;
  let top: number;
  if (el.closest('.app-rail')) {
    // The rail sits on the window edge: the tooltip goes beside it.
    left = r.right + GAP;
    top = r.top + (r.height - height) / 2;
  } else {
    left = r.left + (r.width - width) / 2;
    top = r.bottom + GAP;
    if (top + height > window.innerHeight - 4) top = r.top - height - GAP;
  }
  left = Math.max(4, Math.min(left, window.innerWidth - width - 4));
  tipEl.style.left = `${left}px`;
  tipEl.style.top = `${Math.max(4, top)}px`;
}

function arm(el: HTMLElement, delay: number) {
  hide();
  owner = el;
  const open = () => {
    timer = null;
    if (owner === el && document.contains(el)) show(el);
  };
  if (delay === 0) open();
  else timer = setTimeout(open, delay);
}

export function installNidoTooltip() {
  // mousemove, not only mouseover: React can put a title back on an element the pointer is
  // already over, and the native tooltip would follow.
  document.addEventListener(
    'mousemove',
    (e) => {
      const el = adopt(e.target);
      if (el !== pressed) pressed = null;
      if (el === owner || (el && el === pressed)) return;
      if (!el) return hide();
      arm(el, SHOW_DELAY_MS);
    },
    true
  );
  document.addEventListener(
    'focusin',
    (e) => {
      const el = adopt(e.target);
      if (el && el.matches(':focus-visible')) arm(el, 0);
    },
    true
  );
  document.addEventListener('mouseleave', hide, true);
  document.addEventListener(
    'mousedown',
    (e) => {
      pressed = (e.target as Element).closest?.(SELECTOR) as HTMLElement | null;
    },
    true
  );
  for (const type of ['mousedown', 'keydown', 'wheel', 'scroll', 'focusout', 'contextmenu']) {
    document.addEventListener(type, hide, true);
  }
  window.addEventListener('blur', hide);
}
