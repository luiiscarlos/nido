import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ALargeSmall, AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, Bold, ChevronDown, Italic, Link, List, ListOrdered, type LucideIcon, MoreHorizontal, Quote, RemoveFormatting, Strikethrough, Type, Underline } from "lucide-react";
import { type Text, t } from "./i18n";
import { IconButton, Menu, btn } from "./components/ui";
import { select, selected } from "./editable";
import { EmojiButton } from "./Emojis";
import { slide } from "./components/frame";

type Toggle = "bold" | "italic" | "underline" | "strikeThrough" | "insertUnorderedList" | "insertOrderedList";

// The typefaces that go through to the mail (the same as `FONTS` in Rust).
const fonts = ["Arial", "Georgia", "Verdana", "Courier New", "Times New Roman", "Trebuchet MS"];

/** Buttons with no background and square: they show hover and pressed with the color of the icon and a line under it. */
export const flat = "inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-none px-2 text-[13px] text-muted-foreground hover:text-foreground aria-pressed:text-foreground aria-pressed:shadow-[inset_0_-2px_0_currentColor] data-[state=open]:text-foreground disabled:pointer-events-none disabled:opacity-45";
/** A menu button that says its value: an icon, the text and a chevron. */
const wide = `${flat} gap-0`;
/**
 * What gives way, one by one and in this order, when the bar does not fit: the name of the font
 * (level 1), the name of the size (2), the quote, link and clear buttons, which go into "More" (3),
 * and last the four styles, which go into one menu (4). A level is the first one that fits.
 */
const LAST = 4;
/** The gap between the things in the bar, in px (`gap-0.5`). */
const GAP = 2;

/**
 * Something that folds away: it shrinks to nothing (and is skipped by the keyboard and by screen
 * readers), instead of vanishing, and its natural width stays known to work out what fits.
 * It is shown from level `from` up to, not including, level `until`.
 */
function Fold({ level, from, until, animate, children }: { level: number; from: number; until: number; animate: boolean; children: ReactNode }) {
  const shown = level >= from && level < until;
  return (
    <span
      data-fold
      data-from={from}
      data-until={until}
      inert={!shown}
      className={`grid shrink-0 ${animate ? `transition-[grid-template-columns,opacity] ${slide}` : ""} ${shown ? "grid-cols-[1fr] opacity-100" : "grid-cols-[0fr] opacity-0"}`}
    >
      <span className="flex min-w-0 overflow-hidden">{children}</span>
    </span>
  );
}

/** The line between groups of buttons. */
const divider = <span aria-hidden className="flex w-[9px] shrink-0 justify-center"><span className="h-5 w-px self-center bg-border" /></span>;

// The sizes Gmail writes, so both understand each other's drafts.
const sizes: { id: string; name: Text }[] = [
  { id: "1", name: "Pequeño" },
  { id: "3", name: "Normal" },
  { id: "4", name: "Grande" },
  { id: "6", name: "Muy grande" },
];

const alignments: { id: string; name: Text; Icon: LucideIcon }[] = [
  { id: "justifyLeft", name: "Izquierda", Icon: AlignLeft },
  { id: "justifyCenter", name: "Centro", Icon: AlignCenter },
  { id: "justifyRight", name: "Derecha", Icon: AlignRight },
  { id: "justifyFull", name: "Justificado", Icon: AlignJustify },
];

/** What was written as an address the message can carry. `null`: it is not one. */
export function address(written: string): string | null {
  const text = written.trim();
  const full = /^[a-z][a-z\d+.-]*:(?!\d)/i.test(text) ? text : /^[^\s/@]+@[^\s/@]+$/.test(text) ? `mailto:${text}` : `https://${text}`;
  if (!text || /\s/.test(text) || !URL.canParse(full)) return null;
  return ["http:", "https:", "mailto:"].includes(new URL(full).protocol) ? full : null;
}

/** The link the cursor is in. */
const linkAt = (range: Range | null) => {
  const node = range?.startContainer;
  return (node instanceof Element ? node : node?.parentElement)?.closest<HTMLAnchorElement>("[contenteditable] a") ?? null;
};

/** The buttons of what is being written in `field`. */
export function FormatBar({ field, disabled }: { field: RefObject<HTMLDivElement | null>; disabled: boolean }) {
  // Where the cursor was in the message: a menu or the address of a link take it away.
  const last = useRef<Range | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  useEffect(() => {
    const look = () => {
      const selection = getSelection();
      if (!selection?.rangeCount || !field.current?.contains(selection.anchorNode)) return;
      last.current = selection.getRangeAt(0).cloneRange();
      redraw((n) => n + 1);
    };
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, []);

  /** Puts the cursor back in the message. */
  const back = () => {
    const root = field.current!;
    root.focus();
    const range = last.current;
    const selection = getSelection();
    if (!range || !root.contains(range.commonAncestorContainer) || !selection) return;
    selection.removeAllRanges();
    selection.addRange(range);
  };
  /** Obsolete, but the only way that Ctrl Z undoes. */
  const run = (command: string, value?: string) => {
    back();
    document.execCommand(command, false, value);
    redraw((n) => n + 1);
  };
  // The menu gives the focus back to its button when it closes: the choice waits for that.
  const chosen = useRef<(() => void) | null>(null);
  const closed = (e: Event) => {
    const choice = chosen.current;
    chosen.current = null;
    if (!choice) return;
    e.preventDefault();
    choice();
  };

  const [link, setLink] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const closeLink = () => {
    setLink(null);
    setWrong(false);
    back();
  };
  const setAddress = () => {
    const to = address(link ?? "");
    if (to === null) return setWrong(true);
    closeLink();
    const root = field.current!;
    const there = linkAt(last.current);
    if (there) getSelection()?.selectAllChildren(there);
    else if (getSelection()?.isCollapsed) {
      const [at] = selected(root) ?? [0];
      const text = link!.trim();
      document.execCommand("insertText", false, text);
      select(root, at, at + text.length);
    }
    document.execCommand("createLink", false, to);
    getSelection()?.collapseToEnd();
  };
  const removeLink = () => {
    const there = linkAt(last.current);
    closeLink();
    if (there) getSelection()?.selectAllChildren(there);
    document.execCommand("unlink");
    getSelection()?.collapseToEnd();
  };

  const inside = !!last.current && !!field.current?.contains(last.current.commonAncestorContainer);
  const on = (command: string) => inside && document.queryCommandState(command);
  const size = (inside && document.queryCommandValue("fontSize")) || "3";
  const face = inside ? fonts.find((f) => f.toLowerCase() === String(document.queryCommandValue("fontName")).replace(/["']/g, "").toLowerCase()) : undefined;
  const quoted = inside && String(document.queryCommandValue("formatBlock")).toLowerCase() === "blockquote";
  const alignment = alignments.find((a) => on(a.id)) ?? alignments[0];
  const icon = { size: 16, "aria-hidden": true } as const;
  // The level is the first one that fits, worked out from the natural width of each fold (which does
  // not change while it animates): what does not fold, plus what is shown at that level.
  const [level, setLevel] = useState(0);
  const [wrap, setWrap] = useState(false);
  const [, setWidth] = useState(0);
  const [animate, setAnimate] = useState(false);
  // How many times in a row the measure has changed the layout without anything else changing.
  const changes = useRef(0);
  useEffect(() => {
    const el = bar.current!;
    const watch = new ResizeObserver(() => {
      changes.current = 0;
      setWidth(el.clientWidth);
    });
    watch.observe(el);
    // Not for the first measure: it opens already as it is.
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setAnimate(true)));
    return () => { watch.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const folds = [...el.querySelectorAll<HTMLElement>("[data-fold]")];
    const kids = [...el.children];
    const fixed = kids.reduce((n, k) => n + k.getBoundingClientRect().width, 0) + (kids.length - 1) * GAP - folds.reduce((n, f) => n + f.getBoundingClientRect().width, 0);
    const need = (l: number) => fixed + folds.reduce((n, f) => n + (l >= Number(f.dataset.from) && l < Number(f.dataset.until) ? f.firstElementChild!.scrollWidth : 0), 0);
    const fit = [0, 1, 2, 3, 4].find((l) => need(l) <= el.clientWidth);
    const next = fit ?? LAST;
    const moves = next !== level || wrap !== (fit === undefined);
    if (!moves) {
      changes.current = 0;
      return;
    }
    // A layout that changes the measure that changes the layout would never end: it stays as it is.
    if (++changes.current > 6) {
      if (changes.current === 7) console.warn("format bar: the layout does not settle", { level, next, wrap, width: el.clientWidth, fixed, natural: [0, 1, 2, 3, 4].map(need) });
      return;
    }
    if (next !== level) setLevel(next);
    if (wrap !== (fit === undefined)) setWrap(fit === undefined);
  });
  const quote = () => run("formatBlock", quoted ? "div" : "blockquote");
  const toggleLink = () => (link === null ? setLink(linkAt(last.current)?.getAttribute("href") ?? "") : closeLink());
  const clear = () => { run("removeFormat"); document.execCommand("unlink"); };
  const toggle = (command: Toggle, label: Text, Icon: LucideIcon) => (
    <IconButton label={t(label)} className={flat} aria-pressed={on(command)} disabled={disabled} tabIndex={-1} onClick={() => run(command)}><Icon {...icon} /></IconButton>
  );
  return (
    <div className="border-b border-border py-2">
      {/* A press does not take the cursor out of the message. */}
      <div ref={bar} role="toolbar" aria-label={t("Formato")} className={`flex gap-0.5 ${wrap ? "flex-wrap" : "flex-nowrap"}`} onMouseDown={(e) => e.preventDefault()}>
        <Menu
          label={t("Fuente")}
          heading
          align="start"
          disabled={disabled}
          tabIndex={-1}
          onClosed={closed}
          className={`${wide} max-w-[170px]`}
          icon={<><Type {...icon} className="shrink-0" /><Fold level={level} from={0} until={1} animate={animate}><span className="truncate pl-1.5 pr-0.5">{face ?? t("Fuente")}</span></Fold><ChevronDown size={12} aria-hidden className="ml-1 shrink-0 opacity-70" /></>}
          groups={[fonts.map((f) => ({ label: f, checked: f === face, select: () => { chosen.current = () => run("fontName", f); } }))]}
        />
        <Menu
          label={t("Tamaño del texto")}
          heading
          align="start"
          disabled={disabled}
          tabIndex={-1}
          onClosed={closed}
          className={wide}
          icon={<><ALargeSmall {...icon} size={18} className="shrink-0" /><Fold level={level} from={0} until={2} animate={animate}><span className="truncate pl-1.5 pr-0.5">{t(sizes.find((s) => s.id === size)?.name ?? "Normal")}</span></Fold><ChevronDown size={12} aria-hidden className="ml-1 shrink-0 opacity-70" /></>}
          groups={[sizes.map((s) => ({ label: t(s.name), checked: s.id === size, select: () => { chosen.current = () => run("fontSize", s.id); } }))]}
        />
        {divider}
        <Fold level={level} from={0} until={4} animate={animate}>
          {toggle("bold", "Negrita (Ctrl B)", Bold)}
          {toggle("italic", "Cursiva (Ctrl I)", Italic)}
          {toggle("underline", "Subrayado (Ctrl U)", Underline)}
          {toggle("strikeThrough", "Tachado", Strikethrough)}
        </Fold>
        <Fold level={level} from={4} until={5} animate={animate}>
            <Menu label={t("Estilo del texto")} heading align="start" disabled={disabled} tabIndex={-1} onClosed={closed} className={flat} icon={<><Baseline {...icon} /><ChevronDown size={12} aria-hidden className="opacity-70" /></>} groups={[[
            { label: t("Negrita (Ctrl B)"), Icon: Bold, checked: on("bold"), select: () => { chosen.current = () => run("bold"); } },
            { label: t("Cursiva (Ctrl I)"), Icon: Italic, checked: on("italic"), select: () => { chosen.current = () => run("italic"); } },
            { label: t("Subrayado (Ctrl U)"), Icon: Underline, checked: on("underline"), select: () => { chosen.current = () => run("underline"); } },
            { label: t("Tachado"), Icon: Strikethrough, checked: on("strikeThrough"), select: () => { chosen.current = () => run("strikeThrough"); } },
          ]]} />
        </Fold>
        {divider}
        <div className="flex">
          <Menu label={t("Alineación")} heading align="start" disabled={disabled} tabIndex={-1} onClosed={closed} className={flat} icon={<><alignment.Icon {...icon} /><ChevronDown size={12} aria-hidden className="opacity-70" /></>} groups={[
            alignments.map((a) => ({ label: t(a.name), Icon: a.Icon, checked: a === alignment, select: () => { chosen.current = () => run(a.id); } })),
          ]} />
          <Menu label={t("Listas")} heading align="start" disabled={disabled} tabIndex={-1} onClosed={closed} className={flat} icon={<>{on("insertOrderedList") ? <ListOrdered {...icon} /> : <List {...icon} />}<ChevronDown size={12} aria-hidden className="opacity-70" /></>} groups={[[
            { label: t("Lista con viñetas"), Icon: List, checked: on("insertUnorderedList"), select: () => { chosen.current = () => run("insertUnorderedList"); } },
            { label: t("Lista numerada"), Icon: ListOrdered, checked: on("insertOrderedList"), select: () => { chosen.current = () => run("insertOrderedList"); } },
          ]]} />
        </div>
        {divider}
        <Fold level={level} from={0} until={3} animate={animate}>
          <IconButton label={t("Cita")} className={flat} aria-pressed={quoted} disabled={disabled} tabIndex={-1} onClick={quote}><Quote {...icon} /></IconButton>
          <IconButton label={t("Enlace")} className={flat} aria-pressed={inside && !!linkAt(last.current)} aria-expanded={link !== null} disabled={disabled} tabIndex={-1} onClick={toggleLink}><Link {...icon} /></IconButton>
        </Fold>
        <EmojiButton className={flat} disabled={disabled} tabIndex={-1} onPick={(emoji) => run("insertText", emoji)} />
        <Fold level={level} from={0} until={3} animate={animate}>
          <IconButton label={t("Quitar formato")} className={flat} disabled={disabled} tabIndex={-1} onClick={clear}><RemoveFormatting {...icon} /></IconButton>
        </Fold>
        <Fold level={level} from={3} until={5} animate={animate}>
          <Menu label={t("Más opciones")} heading align="end" disabled={disabled} tabIndex={-1} onClosed={closed} className={flat} icon={<MoreHorizontal {...icon} />} groups={[[
            { label: t("Cita"), Icon: Quote, checked: quoted, select: () => { chosen.current = quote; } },
            { label: t("Enlace"), Icon: Link, select: () => { chosen.current = toggleLink; } },
            { label: t("Quitar formato"), Icon: RemoveFormatting, select: () => { chosen.current = clear; } },
          ]]} />
        </Fold>
      </div>
      {link !== null && (
        <div className="flex items-center gap-2 pt-2 text-[13px]">
          <input
            autoFocus
            aria-label={t("Dirección del enlace")}
            aria-invalid={wrong}
            placeholder="https://"
            value={link}
            onChange={(e) => { setLink(e.target.value); setWrong(false); }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== "Escape") return;
              // Enter would send the message.
              e.preventDefault();
              e.stopPropagation();
              if (e.key === "Enter") setAddress();
              else closeLink();
            }}
            className="h-8 min-w-0 flex-1 rounded-full bg-primary/6 px-3.5 outline-none! placeholder:text-subtle-foreground focus:bg-primary/10"
          />
          {linkAt(last.current) && <button type="button" className={btn.ghost} onClick={removeLink}>{t("Quitar enlace")}</button>}
          <button type="button" className={btn.soft} onClick={setAddress}>{t("Aplicar")}</button>
        </div>
      )}
      {wrong && <p role="alert" className="pt-1.5 text-xs">{t("Escribe una dirección web o de correo.")}</p>}
    </div>
  );
}
