// The window has no native title bar: these are its buttons, plus the resizable column edges.
import { t } from "../i18n";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Minus, Square, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

const control = "grid h-[52px] w-10 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground";

export function WindowControls() {
  const win = () => getCurrentWindow();
  const icon = { size: 16, "aria-hidden": true } as const;
  return (
    <div className="fixed right-0 top-0 z-30 flex">
      <button className={control} aria-label={t("Minimizar")} onClick={() => void win().minimize()}><Minus {...icon} /></button>
      <button className={control} aria-label={t("Maximizar o restaurar")} onClick={() => void win().toggleMaximize()}><Square {...icon} size={13} /></button>
      <button className={`${control} hover:bg-destructive! hover:text-white!`} aria-label={t("Cerrar")} onClick={() => void win().close()}><X {...icon} /></button>
    </div>
  );
}

// `min` in pixels; `max` and `initial` as fractions of the window, like what is saved.
const sidebarRange = { min: 180, max: 0.25, initial: 236 / 1280 };
const listRange = { min: 300, max: 0.44, initial: 380 / 1280 };
// What the reader needs for its actions and the window buttons.
const READER_MIN = 450;
// With the reader under the list: heights, as fractions of what is left below the actions.
const BAR = 52;
const heightRange = { min: 250, initial: 0.5, reader: 200 };

const clamp = (n: number, min: number, max: number) => Math.round(Math.min(Math.max(n, min), Math.max(min, max)));

function saved(key: string, fallback: number) {
  const n = Number(localStorage.getItem(key));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  // Earlier versions saved pixels.
  return n > 1 ? n / window.innerWidth : n;
}

/** Everything that moves with the sidebar, so that it moves as one. */
export const slide = "duration-[260ms] ease-drawer";
const SLIDE = 300;

/** Column widths, and the height of the list over the reader, in pixels: a fraction of the window, so they grow and shrink with it, within what fits. */
export function useColumns() {
  const [sidebar, setSidebar] = useState(() => saved("sidebarWidth", sidebarRange.initial));
  const [list, setList] = useState(() => saved("listWidth", listRange.initial));
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sidebar") === "closed");
  // Only while the sidebar comes or goes: dragging an edge or resizing the window is not animated.
  const [sliding, setSliding] = useState(false);
  const toggle = useCallback(() => {
    setCollapsed((c) => !c);
    setSliding(true);
  }, []);
  useEffect(() => {
    if (!sliding) return;
    const timer = setTimeout(() => setSliding(false), SLIDE);
    return () => clearTimeout(timer);
  }, [sliding, collapsed]);
  const [width, setWidth] = useState(window.innerWidth);
  const [height, setHeight] = useState(() => saved("listHeight", heightRange.initial));
  const [room, setRoom] = useState(window.innerHeight - BAR);
  useEffect(() => {
    const resize = () => {
      setWidth(window.innerWidth);
      setRoom(window.innerHeight - BAR);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "b" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.repeat) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, [contenteditable]")) return;
      e.preventDefault();
      toggle();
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
    localStorage.setItem("listHeight", String(height));
    localStorage.setItem("sidebar", collapsed ? "closed" : "open");
  }, [sidebar, list, height, collapsed]);

  const sidebarMax = Math.min(Math.round(sidebarRange.max * width), width - listRange.min - READER_MIN);
  const shown = clamp(sidebar * width, sidebarRange.min, sidebarMax);
  const s = collapsed ? 0 : shown;
  const listMax = Math.min(Math.round(listRange.max * width), width - s - READER_MIN);
  const heightMax = room - heightRange.reader;
  return {
    collapsed,
    toggle,
    sliding,
    sidebar: { width: s, /** Also while it is hidden. */ shown, min: sidebarRange.min, max: sidebarMax, set: (n: number) => setSidebar(n / width) },
    list: { width: clamp(list * width, listRange.min, listMax), min: listRange.min, max: listMax, set: (n: number) => setList(n / width) },
    rows: { width: clamp(height * room, heightRange.min, heightMax), min: heightRange.min, max: heightMax, set: (n: number) => setHeight(n / room) },
  };
}

export function Resizer({ label, left, column }: {
  label: string;
  /** Where the edge is, from the left of the window. Without it, the edge is the top of the parent. */
  left?: number;
  /** `width` is the height when the edge is horizontal. */
  column: { width: number; min: number; max: number; set: (n: number) => void };
}) {
  const set = (n: number) => column.set(clamp(n, column.min, column.max));
  const flat = left === undefined;
  const at = (e: React.PointerEvent) => (flat ? e.clientY : e.clientX);
  // What to add to the pointer to get the size.
  const grip = useRef(0);
  return (
    <div
      role="separator"
      aria-orientation={flat ? "horizontal" : "vertical"}
      aria-label={label}
      aria-valuenow={column.width}
      aria-valuemin={column.min}
      aria-valuemax={column.max}
      tabIndex={0}
      style={flat ? undefined : { left: left - 3 }}
      className={flat
        ? "group/grip absolute inset-x-0 -top-[5px] z-20 grid h-2.5 cursor-row-resize touch-none place-items-center"
        : "absolute inset-y-0 z-20 w-1.5 cursor-col-resize touch-none hover:bg-accent active:bg-accent"}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        grip.current = column.width - at(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) set(at(e) + grip.current);
      }}
      onKeyDown={(e) => {
        const step = e.key === (flat ? "ArrowUp" : "ArrowLeft") ? -16 : e.key === (flat ? "ArrowDown" : "ArrowRight") ? 16 : 0;
        if (!step) return;
        e.preventDefault();
        set(column.width + step);
      }}
    >
      {flat && <span aria-hidden className="h-1 w-9 rounded-full bg-border group-hover/grip:bg-subtle-foreground group-active/grip:bg-subtle-foreground" />}
    </div>
  );
}
