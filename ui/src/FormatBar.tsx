import { type RefObject, useEffect, useRef, useState } from "react";
import { ALargeSmall, AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, Bold, ChevronDown, Italic, Link, List, ListOrdered, type LucideIcon, Quote, RemoveFormatting, Strikethrough, Type, Underline } from "lucide-react";
import { type Text, t } from "./i18n";
import { IconButton, Menu, btn } from "./components/ui";
import { select, selected } from "./editable";
import { EmojiButton } from "./Emojis";

type Toggle = "bold" | "italic" | "underline" | "strikeThrough" | "insertUnorderedList" | "insertOrderedList";

// The typefaces that go through to the mail (the same as `FONTS` in Rust).
const fonts = ["Arial", "Georgia", "Verdana", "Courier New", "Times New Roman", "Trebuchet MS"];

/** A menu button that says its value: an icon, the text and a chevron. */
const wide = "inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full bg-primary/6 px-2.5 text-[13px] hover:bg-primary/10 data-[state=open]:bg-primary/14 disabled:pointer-events-none disabled:opacity-45 @[660px]/bar:gap-1.5 @[660px]/bar:pl-3 @[660px]/bar:pr-2.5";
/** The value of those buttons, which goes when there is no room: the icon and the chevron stay. */
const roomy = "hidden @[660px]/bar:inline";
/** A menu inside a group of icons: the icon and its chevron. */
const inGroup = `${btn.icon} w-auto! gap-1 px-2.5`;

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
  const toggle = (command: Toggle, label: Text, Icon: LucideIcon) => (
    <IconButton label={t(label)} aria-pressed={on(command)} disabled={disabled} tabIndex={-1} onClick={() => run(command)}><Icon {...icon} /></IconButton>
  );
  const group = `${btn.group} [&>[aria-pressed=true]]:bg-primary/14`;
  return (
    <div className="@container/bar border-b border-border py-2">
      {/* A press does not take the cursor out of the message. */}
      <div role="toolbar" aria-label={t("Formato")} className="flex flex-wrap gap-1.5" onMouseDown={(e) => e.preventDefault()}>
        <Menu
          label={t("Fuente")}
          heading
          align="start"
          disabled={disabled}
          tabIndex={-1}
          onClosed={closed}
          className={`${wide} @[660px]/bar:max-w-[170px]`}
          icon={<><Type {...icon} className="shrink-0" /><span className={`${roomy} truncate`}>{face ?? t("Fuente")}</span><ChevronDown size={12} aria-hidden className="shrink-0 opacity-70" /></>}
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
          icon={<><ALargeSmall {...icon} size={18} className="shrink-0" /><span className={`${roomy} truncate`}>{t(sizes.find((s) => s.id === size)?.name ?? "Normal")}</span><ChevronDown size={12} aria-hidden className="shrink-0 opacity-70" /></>}
          groups={[sizes.map((s) => ({ label: t(s.name), checked: s.id === size, select: () => { chosen.current = () => run("fontSize", s.id); } }))]}
        />
        <div className="hidden @[660px]/bar:block">
          <div className={group}>
            {toggle("bold", "Negrita (Ctrl B)", Bold)}
            {toggle("italic", "Cursiva (Ctrl I)", Italic)}
            {toggle("underline", "Subrayado (Ctrl U)", Underline)}
            {toggle("strikeThrough", "Tachado", Strikethrough)}
          </div>
        </div>
        {/* With no room, the four share one menu. */}
        <div className="@[660px]/bar:hidden"><div className={group}>
          <Menu label={t("Estilo del texto")} heading align="start" disabled={disabled} tabIndex={-1} onClosed={closed} className={inGroup} icon={<><Baseline {...icon} /><ChevronDown size={12} aria-hidden className="opacity-70" /></>} groups={[[
            { label: t("Negrita (Ctrl B)"), Icon: Bold, checked: on("bold"), select: () => { chosen.current = () => run("bold"); } },
            { label: t("Cursiva (Ctrl I)"), Icon: Italic, checked: on("italic"), select: () => { chosen.current = () => run("italic"); } },
            { label: t("Subrayado (Ctrl U)"), Icon: Underline, checked: on("underline"), select: () => { chosen.current = () => run("underline"); } },
            { label: t("Tachado"), Icon: Strikethrough, checked: on("strikeThrough"), select: () => { chosen.current = () => run("strikeThrough"); } },
          ]]} />
        </div></div>
        <div className={group}>
          <Menu label={t("Alineación")} heading align="start" disabled={disabled} tabIndex={-1} onClosed={closed} className={inGroup} icon={<><alignment.Icon {...icon} /><ChevronDown size={12} aria-hidden className="opacity-70" /></>} groups={[
            alignments.map((a) => ({ label: t(a.name), Icon: a.Icon, checked: a === alignment, select: () => { chosen.current = () => run(a.id); } })),
          ]} />
          <Menu label={t("Listas")} heading align="start" disabled={disabled} tabIndex={-1} onClosed={closed} className={inGroup} icon={<>{on("insertOrderedList") ? <ListOrdered {...icon} /> : <List {...icon} />}<ChevronDown size={12} aria-hidden className="opacity-70" /></>} groups={[[
            { label: t("Lista con viñetas"), Icon: List, checked: on("insertUnorderedList"), select: () => { chosen.current = () => run("insertUnorderedList"); } },
            { label: t("Lista numerada"), Icon: ListOrdered, checked: on("insertOrderedList"), select: () => { chosen.current = () => run("insertOrderedList"); } },
          ]]} />
        </div>
        <div className={group}>
          <IconButton label={t("Cita")} aria-pressed={quoted} disabled={disabled} tabIndex={-1} onClick={() => run("formatBlock", quoted ? "div" : "blockquote")}><Quote {...icon} /></IconButton>
          <IconButton label={t("Enlace")} aria-pressed={inside && !!linkAt(last.current)} aria-expanded={link !== null} disabled={disabled} tabIndex={-1} onClick={() => (link === null ? setLink(linkAt(last.current)?.getAttribute("href") ?? "") : closeLink())}><Link {...icon} /></IconButton>
          <EmojiButton disabled={disabled} tabIndex={-1} onPick={(emoji) => run("insertText", emoji)} />
          <IconButton label={t("Quitar formato")} disabled={disabled} tabIndex={-1} onClick={() => { run("removeFormat"); document.execCommand("unlink"); }}><RemoveFormatting {...icon} /></IconButton>
        </div>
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
