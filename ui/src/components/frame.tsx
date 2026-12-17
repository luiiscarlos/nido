// The window has no native title bar: these are its buttons, plus the resizable column edges.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

const control = "grid h-[52px] w-10 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground";

export function WindowControls() {
  const win = () => getCurrentWindow();
  const icon = { size: 16, "aria-hidden": true } as const;
  return (
    <div className="fixed right-0 top-0 z-30 flex">
      <button className={control} aria-label="Minimizar" onClick={() => void win().minimize()}><Minus {...icon} /></button>
      <button className={control} aria-label="Maximizar o restaurar" onClick={() => void win().toggleMaximize()}><Square {...icon} size={13} /></button>
      <button className={`${control} hover:bg-destructive! hover:text-white!`} aria-label="Cerrar" onClick={() => void win().close()}><X {...icon} /></button>
    </div>
  );
}

// `min` in pixels; `max` and `initial` as fractions of the window, like what is saved.
const sidebarRange = { min: 180, max: 0.25, initial: 236 / 1280 };
const listRange = { min: 300, max: 0.44, initial: 380 / 1280 };
// What the reader needs for its actions and the window buttons.
const READER_MIN = 450;

const clamp = (n: number, min: number, max: number) => Math.round(Math.min(Math.max(n, min), Math.max(min, max)));

function saved(key: string, fallback: number) {
  const n = Number(localStorage.getItem(key));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  // Earlier versions saved pixels.
  return n > 1 ? n / window.innerWidth : n;
}

/** Column widths in pixels: a fraction of the window, so they grow and shrink with it, within what fits. */
export function useColumns() {
  const [sidebar, setSidebar] = useState(() => saved("sidebarWidth", sidebarRange.initial));
  const [list, setList] = useState(() => saved("listWidth", listRange.initial));
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sidebar") === "closed");
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "b" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.repeat) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, [contenteditable]")) return;
      e.preventDefault();
      setCollapsed((c) => !c);
    };
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    localStorage.setItem("sidebarWidth", String(sidebar));
    localStorage.setItem("listWidth", String(list));
    localStorage.setItem("sidebar", collapsed ? "closed" : "open");
  }, [sidebar, list, collapsed]);

  const sidebarMax = Math.min(Math.round(sidebarRange.max * width), width - listRange.min - READER_MIN);
  const s = collapsed ? 0 : clamp(sidebar * width, sidebarRange.min, sidebarMax);
  const listMax = Math.min(Math.round(listRange.max * width), width - s - READER_MIN);
  return {
    collapsed,
    toggle: useCallback(() => setCollapsed((c) => !c), []),
    sidebar: { width: s, min: sidebarRange.min, max: sidebarMax, set: (n: number) => setSidebar(n / width) },
    list: { width: clamp(list * width, listRange.min, listMax), min: listRange.min, max: listMax, set: (n: number) => setList(n / width) },
  };
}

export function Resizer({ label, left, column }: {
  label: string;
  /** Where the edge is, from the left of the window. */
  left: number;
  column: { width: number; min: number; max: number; set: (n: number) => void };
}) {
  const set = (n: number) => column.set(clamp(n, column.min, column.max));
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={column.width}
      aria-valuemin={column.min}
      aria-valuemax={column.max}
      tabIndex={0}
      style={{ left: left - 3 }}
      className="absolute inset-y-0 z-20 w-1.5 cursor-col-resize touch-none hover:bg-accent active:bg-accent"
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) set(e.clientX - (left - column.width));
      }}
      onKeyDown={(e) => {
        const step = e.key === "ArrowLeft" ? -16 : e.key === "ArrowRight" ? 16 : 0;
        if (!step) return;
        e.preventDefault();
        set(column.width + step);
      }}
    />
  );
}
