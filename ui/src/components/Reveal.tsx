import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";

/** How long it takes to open or close, in ms. */
const TIME = 200;

/**
 * Shows and hides `children` growing and shrinking in place, instead of appearing and vanishing:
 * what is below it moves smoothly. It keeps them for as long as it takes to close. Open from the
 * start, it shows no animation.
 */
export function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  // Done opening: a menu that hangs from inside it may go beyond its edge again.
  const [settled, setSettled] = useState(open);
  // Each time it opens its content starts anew, even if it had not finished closing.
  const [opened, setOpened] = useState(0);
  const first = useRef(true);
  useEffect(() => {
    const starting = first.current;
    first.current = false;
    if (open) {
      if (!starting) setOpened((n) => n + 1);
      setMounted(true);
      setSettled(false);
      // Two frames: first it is drawn closed, so there is something to grow from.
      let second = 0;
      const first = requestAnimationFrame(() => { second = requestAnimationFrame(() => setShown(true)); });
      const done = setTimeout(() => setSettled(true), TIME);
      return () => { cancelAnimationFrame(first); cancelAnimationFrame(second); clearTimeout(done); };
    }
    setShown(false);
    setSettled(false);
    // A timer and not `transitionend`: with reduced motion there is no transition to end.
    const gone = setTimeout(() => setMounted(false), TIME);
    return () => clearTimeout(gone);
  }, [open]);
  if (!mounted) return null;
  return (
    <div className={`grid transition-[grid-template-rows,opacity] duration-200 ease-(--ease-nido) ${shown ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}>
      <div className={`min-h-0 ${settled && shown ? "" : "overflow-hidden"}`}><Fragment key={opened}>{children}</Fragment></div>
    </div>
  );
}
