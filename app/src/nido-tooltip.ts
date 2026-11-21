// Nido: the app's one tooltip. It takes over every `title` attribute (and `data-tip`) in the
// window, so the native Windows tooltip never shows. Only controls get a tooltip (buttons,
// links, the thread's status icons); a `title` on anything else, like the mail's own iframe or
// a truncated name, is silenced without showing anything. The title is lifted off the element while
// the tooltip is up (that is what stops the native one) and put back when it hides.

const SHOW_DELAY_MS = 450;
const GAP = 8;
const SELECTOR = '[title],[data-tip]';
const CONTROL = 'button,[role=button],a[href],.btn,.thread-icon,.mail-important-icon,[data-tip]';

let tipEl: HTMLDivElement | null = null;
let owner: HTMLElement | null = null;
let stashedTitle: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function textOf(el: HTMLElement) {
  return (el.getAttribute('data-tip') || el.getAttribute('title') || '').trim();
}

function hide() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (tipEl) {
    tipEl.remove();
    tipEl = null;
  }
  if (owner) {
    if (stashedTitle !== null && !owner.hasAttribute('title'))
      owner.setAttribute('title', stashedTitle);
    owner.removeAttribute('aria-describedby');
  }
  owner = null;
  stashedTitle = null;
}

function show(el: HTMLElement, text: string) {
  tipEl = document.createElement('div');
  tipEl.className = 'nido-tooltip';
  tipEl.id = 'nido-tooltip';
  tipEl.setAttribute('role', 'tooltip');
  tipEl.textContent = text;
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
  const text = textOf(el);
  if (!text) return;
  hide();
  owner = el;
  if (el.hasAttribute('title')) {
    stashedTitle = el.getAttribute('title');
    el.removeAttribute('title');
  }
  if (!el.matches(CONTROL)) return;
  const open = () => {
    timer = null;
    if (owner === el && document.contains(el)) show(el, text);
  };
  if (delay === 0) open();
  else timer = setTimeout(open, delay);
}

export function installNidoTooltip() {
  document.addEventListener(
    'mouseover',
    (e) => {
      const el = (e.target as Element).closest?.(SELECTOR) as HTMLElement | null;
      if (el === owner) return;
      if (!el) return hide();
      arm(el, SHOW_DELAY_MS);
    },
    true
  );
  document.addEventListener(
    'focusin',
    (e) => {
      const el = (e.target as Element).closest?.(SELECTOR) as HTMLElement | null;
      if (el && el.matches(':focus-visible')) arm(el, 0);
    },
    true
  );
  document.addEventListener('mouseleave', hide, true);
  for (const type of ['mousedown', 'keydown', 'wheel', 'scroll', 'focusout', 'contextmenu']) {
    document.addEventListener(type, hide, true);
  }
  window.addEventListener('blur', hide);
}
