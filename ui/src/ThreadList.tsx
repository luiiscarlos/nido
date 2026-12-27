import { type Text, t as tr, viewName } from "./i18n";
import { type ComponentType, type ReactElement, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Archive, ArchiveRestore, Bell, BellOff, CalendarDays, Check, ChevronRight, CircleUserRound, Ellipsis, Flag, FlagOff, Forward, Inbox, type LucideProps, Mail, MailOpen, OctagonAlert, PanelLeftOpen, Paperclip, Pin, PinOff, Reply, ReplyAll, Search, SquareCheck, SquareMinus, Star, StarOff, Tag, Trash2, User, X } from "lucide-react";
import { Avatar, IconButton, LabelIcon, Menu, type MenuItem, RightClick, btn } from "./components/ui";
import type { Action, Filed, Filters, Place, Sort, Thread, View } from "./api";
import { slide } from "./components/frame";
import { LabelsAt } from "./LabelMenu";
import { SearchHelp } from "./SearchHelp";
import { JumpToDate, dayOf, startAt } from "./JumpToDate";
import { ListTools, active } from "./ListTools";
import { fold, number, shortDate } from "./format";
import { type Busy, SyncStatus } from "./SyncStatus";

export type Answer = "reply" | "replyAll" | "forward" | "forwardAttached";

export interface Open {
  account: string;
  id: string;
  message: string;
  pinned: boolean;
  starred: boolean;
  flagged: boolean;
  muted: boolean;
  unread: boolean;
  /** Where it was opened from. */
  place: Place;
  filed: Filed;
}

interface Props {
  title: string;
  /** Messages in the view; `null` until they are known. */
  total: number | null;
  unread: number;
  /** The rows come from more than one account, so each says which. */
  severalAccounts: boolean;
  /** Shown in place of the conversations. */
  instead: ReactNode;
  /** The sidebar is hidden: the button that brings it back goes here. */
  collapsed: boolean;
  onExpand: () => void;
  busy: Busy;
  connected: boolean;
  syncEnd: "failed" | "stopped" | null;
  syncedAt: number | null;
  onCancelLogin: () => void;
  onAccounts: () => void;
  /** Everything together and each account alone, to choose from; empty with one account. */
  scopes: MenuItem[];
  onAct: (ts: Thread[], action: Action) => void;
  /** Starts an answer to the latest message; `null` while another one is being written. */
  onAnswer: ((t: Thread, kind: Answer) => void) | null;
  acting: boolean;
  place: Place;
  open: Open | null;
  onOpen: (t: Open) => void;
  pinned: Thread[];
  threads: Thread[];
  /** The labels that show on the rows that carry them: not the one of the view, which all do. */
  labels: View[];
  more: boolean;
  loading: boolean;
  onMore: () => void;
  query: string;
  onQuery: (q: string) => void;
  onSubmit: () => void;
  notice: string | null;
  snippet: boolean;
  /** The initial of who writes, on each row. */
  photos: boolean;
  onPhotos: (on: boolean) => void;
  /** The list has the whole width: one line per conversation. */
  wide: boolean;
  /** Ctrl K: the list has to be on screen. */
  onSearch: () => void;
  /** `null` until it is known. */
  sort: Sort | null;
  onSort: (sort: Sort) => void;
  filters: Filters;
  onFilters: (filters: Filters) => void;
  /** Selection mode: a tick box on every row, and the toolbar acts on the ticked ones. */
  selecting: boolean;
  onSelecting: (on: boolean) => void;
  /** The ticked conversations, by key (`account/id`). */
  marks: Map<string, Thread>;
  onMark: (t: Thread) => void;
  /** Every conversation of the view, also the ones not loaded yet; `false`: none. */
  onMarkAll: (on: boolean) => void;
}

/** `text` with the words of the search marked, ignoring case and accents. */
function Marked({ text, query }: { text: string; query: string }) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return text;
  // Folding can change the length: keep where each folded character came from.
  let folded = "";
  const from: number[] = [];
  let at = 0;
  for (const char of text) {
    const f = fold(char);
    folded += f;
    for (let i = 0; i < f.length; i++) from.push(at);
    at += char.length;
  }
  from.push(text.length);
  const ranges: [number, number][] = [];
  for (const word of words)
    for (let i = folded.indexOf(word); i >= 0; i = folded.indexOf(word, i + word.length))
      ranges.push([from[i], from[i + word.length]]);
  ranges.sort((a, b) => a[0] - b[0]);
  const out: React.ReactNode[] = [];
  let done = 0;
  for (const [start, end] of ranges) {
    if (end <= done) continue;
    out.push(text.slice(done, Math.max(start, done)));
    out.push(<mark key={end} className="rounded-[3px] bg-foreground/18 text-inherit">{text.slice(Math.max(start, done), end)}</mark>);
    done = end;
  }
  out.push(text.slice(done));
  return out;
}

/** The spam icon struck through: the two actions are a pair. */
const NotSpam = (props: LucideProps) => <OctagonAlert {...props}><path d="m3 3 18 18" /></OctagonAlert>;

/** How a conversation goes back to the inbox from the views it was put away in. */
export const restore = {
  trash: { label: "Devolver a la bandeja de entrada", Icon: Inbox },
  spam: { label: "No es spam", Icon: NotSpam },
  archive: { label: "Devolver a la bandeja de entrada", Icon: ArchiveRestore },
} as const;

/** What can be done with them: with any in the inbox, archive; if all are archived, bring back. */
export const filing = (on: { filed: Filed }[]) =>
  on.some((t) => t.filed === "inbox") ? "archive" : on.length > 0 && on.every((t) => t.filed === "archive") ? "restore" : null;

/** The shape of a row and of its actions, also for the outbox. */
export const rowBox = (wide: boolean, photos = false) =>
  `relative isolate flex w-full pr-[18px] text-left before:absolute before:inset-x-2 before:bottom-px before:top-0 before:-z-10 before:rounded-xl before:bg-(--row) after:absolute after:bottom-0 after:right-[18px] after:h-px after:bg-border ${wide ? "h-11 items-center gap-3 pl-[68px] after:left-[68px]" : `flex-col pt-[11px] ${photos ? "pl-[88px] after:left-[88px]" : "pl-[43px] after:left-[43px]"}`}`;
/** The text fades into the row under them, and a click on the fade still opens it. */
export const rowActions = "pointer-events-none absolute right-3.5 flex items-center rounded-r-lg bg-linear-to-r from-transparent to-(--row) to-[44px] pl-11 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [&>button]:hover:bg-primary/12 focus-within:[&>button]:pointer-events-auto group-hover:[&>button]:pointer-events-auto";
export const rowHover = "[--row:var(--background)] hover:[--row:color-mix(in_srgb,var(--muted)_45%,var(--background))]";

/** How many labels a row shows, before how many more there are. */
const MAX_LABELS = 3;

interface RowProps {
  t: Thread;
  /** The line that ends the pinned ones takes the place of its own. */
  bare: boolean;
  selected: boolean;
  pinned: boolean;
  snippet: boolean;
  photos: boolean;
  wide: boolean;
  query: string;
  /** Which account it belongs to, when there is more than one. */
  origin: string | null;
  labels: View[];
  acting: boolean;
  place: Place;
  selecting: boolean;
  marked: boolean;
  onAct: (action: Action) => void;
  onOpen: () => void;
  menu: () => (MenuItem | false)[][];
}

/** The star or the flag of a row: always there once it is on, and otherwise under the pointer. */
const Mark = ({ on, label, Icon, disabled, selecting, onClick, className }: { on: boolean; label: string; Icon: ComponentType<LucideProps>; disabled: boolean; selecting: boolean; onClick: () => void; className: string }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    disabled={disabled || selecting}
    onClick={onClick}
    className={`absolute grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-accent ${on ? "" : selecting ? "hidden" : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100"} ${className}`}
  >
    <Icon size={14} aria-hidden className={on ? "fill-current" : undefined} />
  </button>
);

function Row({ menu, t, bare, selected, pinned, snippet, photos, wide, query, origin, labels, acting, place, selecting, marked, onAct, onOpen }: RowProps) {
  const unread = t.unread > 0;
  const meta = selected ? "text-muted-foreground" : "text-subtle-foreground";
  const icon = { size: 16, "aria-hidden": true } as const;
  const to = filing([t]);
  const back = place ? restore[place] : to === "restore" ? restore.archive : null;
  const subject = unread ? "font-[660] text-foreground" : "text-foreground dark:text-muted-foreground";
  const end = (
    <>
      {origin && <span className={`truncate text-[13px] ${wide ? "max-w-32 shrink-0" : "min-w-0"} ${meta}`}>{origin}</span>}
      {labels.length > 0 && (
        <span className="flex shrink-0 items-center gap-1 self-center">
          {labels.slice(0, MAX_LABELS).map((b) => (
            <span key={b.id} role="img" aria-label={viewName(b)} title={viewName(b)}><LabelIcon color={b.color ?? undefined} size={12} className={b.color ? undefined : meta} /></span>
          ))}
          {labels.length > MAX_LABELS && <span aria-label={tr("Y {n} más", { n: labels.length - MAX_LABELS })} title={labels.slice(MAX_LABELS).map(viewName).join(", ")} role="img" className={`text-[11px] ${meta}`}>+{labels.length - MAX_LABELS}</span>}
        </span>
      )}
      {pinned && <Pin size={12} aria-label={tr("Fijada")} className={`shrink-0 self-center ${meta}`} />}
      {t.muted && <BellOff size={12} aria-label={tr("Silenciada")} className={`shrink-0 self-center ${meta}`} />}
      <time className={`shrink-0 text-[13px] tabular-nums ${meta}`}>{shortDate(t.date)}</time>
      {!selecting && <ChevronRight size={14} strokeWidth={1.6} aria-hidden className={`-mx-1 shrink-0 self-center ${meta}`} />}
    </>
  );
  return (
    <RightClick groups={menu} disabled={acting}>
    <li className={`group relative ${marked || (selected && !selecting) ? "[--row:var(--accent)]" : `${rowHover} data-[state=open]:[--row:var(--muted)]`}`}>
      <button
        aria-current={!selecting && selected ? true : undefined}
        role={selecting ? "checkbox" : undefined}
        aria-checked={selecting ? marked : undefined}
        onClick={onOpen}
        className={`${rowBox(wide, photos)} ${wide ? "" : snippet ? "h-[104px]" : "h-[69px]"} ${bare ? "after:hidden" : ""}`}
      >
        {selecting && (
          <span aria-hidden className={`absolute left-[17px] ${wide ? "top-3.5" : "top-[16px]"} grid size-4 place-items-center rounded-[5px] border ${marked ? "border-primary bg-primary text-primary-foreground" : "border-subtle-foreground"}`}>
            {marked && <Check size={12} strokeWidth={2.4} />}
          </span>
        )}
        {unread && !selecting && (
          <span role="img" aria-label={tr("No leída")} className="absolute left-[21px] top-[18px] size-2 rounded-full bg-primary" />
        )}
        {photos && <Avatar from={t.from} photo={t.photo} logo={t.logo} kind={t.kind} className={wide ? "size-7 text-xs" : "absolute left-10 top-3.5 size-9 text-sm"} />}
        {wide ? (
          <>
            <span className="w-[200px] shrink-0 truncate font-[660]"><Marked text={t.from} query={query} /></span>
            <span className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className={`max-w-[60%] shrink-0 truncate ${subject}`}><Marked text={t.subject || tr("(sin asunto)")} query={query} /></span>
              {snippet && t.snippet && <span className={`min-w-0 truncate text-[13px] ${meta}`}>— <Marked text={t.snippet} query={query} /></span>}
            </span>
            {end}
          </>
        ) : (
        <>
        <span className="flex w-full items-baseline gap-2 leading-6">
          <span className="min-w-[35%] flex-1 truncate font-[660]"><Marked text={t.from} query={query} /></span>
          {end}
        </span>
        <span className={`block w-full truncate leading-[21px] ${subject}`}><Marked text={t.subject || tr("(sin asunto)")} query={query} /></span>
        {snippet && <span className={`line-clamp-2 text-[13px] leading-[18px] ${meta}`}><Marked text={t.snippet} query={query} /></span>}
        </>
        )}
      </button>
      {/* The star and, under it, the flag, in the column of marks. */}
      <Mark on={t.starred} label={t.starred ? tr("Quitar estrella") : tr("Destacar")} Icon={Star} disabled={acting} selecting={selecting} onClick={() => onAct({ kind: t.starred ? "unstar" : "star" })} className={wide ? "left-[38px] top-0.5" : `left-[15px] ${snippet ? "top-[34px]" : "top-[30px]"}`} />
      {/* There are no flags in the trash nor in spam. */}
      {!place && <Mark on={t.flagged} label={t.flagged ? tr("Quitar bandera") : tr("Marcar con bandera")} Icon={Flag} disabled={acting} selecting={selecting} onClick={() => onAct({ kind: t.flagged ? "unflag" : "flag" })} className={wide ? "left-[38px] top-[22px]" : `left-[15px] ${snippet ? "top-[56px]" : "top-[48px]"}`} />}
      {!selecting && <div className={`${rowActions} ${wide ? "bottom-0.5 h-10" : snippet ? "bottom-2 h-10" : "bottom-[7px] h-8"}`}>
        {back ? (
          <IconButton label={tr(back.label)} disabled={acting} onClick={() => onAct({ kind: "restore" })}><back.Icon {...icon} /></IconButton>
        ) : to && (
          <IconButton label={tr("Archivar")} disabled={acting} onClick={() => onAct({ kind: "archive" })}><Archive {...icon} /></IconButton>
        )}
        {place !== "trash" && <IconButton label={tr("Mover a la papelera")} disabled={acting} onClick={() => onAct({ kind: "trash" })}><Trash2 {...icon} /></IconButton>}
        {unread ? (
          <IconButton label={tr("Marcar como leído")} disabled={acting} onClick={() => onAct({ kind: "read" })}><MailOpen {...icon} /></IconButton>
        ) : (
          <IconButton label={tr("Marcar como no leído")} disabled={acting} onClick={() => onAct({ kind: "unread" })}><Mail {...icon} /></IconButton>
        )}
      </div>}
    </li>
    </RightClick>
  );
}

// Account ids are `provider:address`.
export const address = (account: string) => account.slice(account.indexOf(":") + 1);

// The line between the pinned ones and the rest has its margins inside.
const SECTION_HEIGHT = { pinned: 28, rest: 11 };
const section = "flex h-7 items-center gap-1.5 px-[18px] pt-1.5 text-[11.5px] font-semibold text-muted-foreground";
// Rows kept mounted above and below what is visible, so scrolling and tabbing never hit a gap.
const OVERSCAN = 8;

// A space that does not break keeps the line in place while the count is not known.
const summary = (total: number | null, unread: number, filters: string[]) =>
  [total !== null && (total === 1 ? tr("1 mensaje") : tr("{n} mensajes", { n: number(total) })), ...(filters.length > 0 ? filters : [unread > 0 && tr("{n} sin leer", { n: number(unread) })])]
    .filter(Boolean)
    .join(", ") || "\u00a0";

export function ThreadList(props: Props) {
  const { title, open, onOpen, pinned, threads, more, loading, onMore } = props;
  // Where the right-click menu was opened, and what is being labelled from it.
  const pointer = useRef({ x: 0, y: 0 });
  const [labelling, setLabelling] = useState<{ on: Thread[]; x: number; y: number } | null>(null);
  // On a ticked row the menu is for all the ticked ones, with what makes sense for several.
  const menu = (t: Thread) => () => {
    const ticked = props.marks.has(`${t.account}/${t.id}`);
    const on = ticked ? [...props.marks.values()] : [t];
    const one = on.length === 1;
    const { place, onAnswer } = props;
    const answer = (kind: Answer) => ({ opens: true, select: () => onAnswer?.(t, kind) });
    const to = filing(on);
    const act = (label: Text, Icon: NonNullable<MenuItem["Icon"]>, action: Action): MenuItem => ({ label: tr(label), Icon, select: () => props.onAct(on, action) });
    const back = (from: keyof typeof restore) => act(restore[from].label, restore[from].Icon, { kind: "restore" });
    const find = (text: string): MenuItem | false => one && text.trim() !== "" && { label: tr("Buscar «{text}»", { text }), Icon: Search, select: () => props.onQuery(text.slice(0, 500)) };
    return [
      [
        ticked
          ? { label: tr("Deseleccionar"), Icon: SquareMinus, select: () => on.forEach(props.onMark) }
          : { label: tr("Seleccionar"), Icon: SquareCheck, select: () => { props.onSelecting(true); props.onMark(t); } },
      ],
      [find(t.address), find(t.subject)],
      [
        one && onAnswer !== null && { label: tr("Responder"), Icon: Reply, ...answer("reply") },
        one && onAnswer !== null && t.replyAll && { label: tr("Responder a todos"), Icon: ReplyAll, ...answer("replyAll") },
        one && onAnswer !== null && { label: tr("Reenviar"), Icon: Forward, ...answer("forward") },
        one && onAnswer !== null && { label: tr("Reenviar como adjunto"), Icon: Paperclip, ...answer("forwardAttached") },
      ],
      [
        place === "trash" ? back("trash") : place !== "spam" && (to === "restore" ? back("archive") : to === "archive" && act("Archivar", Archive, { kind: "archive" })),
        on.every((x) => x.unread === 0) ? act("Marcar como no leído", Mail, { kind: "unread" }) : act("Marcar como leído", MailOpen, { kind: "read" }),
        on.every((x) => x.starred) ? act("Quitar estrella", StarOff, { kind: "unstar" }) : act("Destacar", Star, { kind: "star" }),
        one && !place && (pinned.includes(t) ? act("Desfijar", PinOff, { kind: "unpin" }) : act("Fijar arriba", Pin, { kind: "pin" })),
        !place && (on.every((x) => x.flagged) ? act("Quitar bandera", FlagOff, { kind: "unflag" }) : act("Marcar con bandera", Flag, { kind: "flag" })),
        !place && (on.every((x) => x.muted) ? act("Dejar de silenciar", Bell, { kind: "unmute" }) : act("Silenciar", BellOff, { kind: "mute" })),
        // Each account has its own labels.
        on.every((x) => x.account === t.account) && { label: tr("Etiquetar como…"), Icon: Tag, opens: true, select: () => setLabelling({ on, ...pointer.current }) },
      ],
      [
        place !== "trash" && act("Mover a la papelera", Trash2, { kind: "trash" }),
        place === "spam" ? back("spam") : act("Marcar como spam", OctagonAlert, { kind: "spam" }),
      ],
    ];
  };
  // Scrolling renders the list again with the same props: the rows already made are kept, and React skips them.
  const rows = useMemo(() => new Map<Thread, ReactElement>(), [props]);
  const row = (t: Thread) => rows.get(t) ?? rows.set(t, makeRow(t)).get(t);
  const makeRow = (t: Thread) => (
    <Row
      key={`${t.account}/${t.id}`}
      t={t}
      pinned={pinned.includes(t)}
      bare={threads.length > 0 && t === pinned.at(-1)}
      query={props.query}
      origin={props.severalAccounts ? address(t.account).split("@")[0] : null}
      labels={props.labels.filter((b) => t.labels.includes(b.id))}
      acting={props.acting}
      place={props.place}
      selecting={props.selecting}
      marked={props.marks.has(`${t.account}/${t.id}`)}
      menu={menu(t)}
      onAct={(action) => props.onAct([t], action)}
      snippet={props.snippet}
      photos={props.photos}
      wide={props.wide}
      selected={open?.account === t.account && open.id === t.id}
      onOpen={() =>
        props.selecting ? props.onMark(t) : onOpen({ account: t.account, id: t.id, message: t.message, pinned: pinned.includes(t), starred: t.starred, flagged: t.flagged, muted: t.muted, unread: t.unread > 0, place: props.place, filed: t.filed })
      }
    />
  );
  // Only the rows near the viewport are in the DOM. Every height is known, so no measuring.
  const scroller = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(0);
  const saved = useRef(0);
  useLayoutEffect(() => {
    const el = scroller.current!;
    const observer = new ResizeObserver(() => {
      // Hidden behind the settings: keep what was measured, and put the scroll back on return.
      if (el.clientHeight === 0) return;
      setViewport(el.clientHeight);
      el.scrollTop = saved.current;
      setScrollTop(el.scrollTop);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const items: (Thread | "pinned" | "rest")[] = [
    ...(pinned.length > 0 ? (["pinned", ...pinned] as const) : []),
    ...(pinned.length > 0 && threads.length > 0 ? (["rest"] as const) : []),
    ...threads,
  ];
  const rowHeight = props.wide ? 44 : props.snippet ? 104 : 69;
  let first = -1;
  let last = -1;
  let above = 0;
  let below = 0;
  let y = 0;
  for (const [i, item] of items.entries()) {
    const h = typeof item === "string" ? SECTION_HEIGHT[item] : rowHeight;
    if (y + h < scrollTop - OVERSCAN * rowHeight) above += h;
    else if (y > scrollTop + viewport + OVERSCAN * rowHeight) below += h;
    else {
      if (first < 0) first = i;
      last = i;
    }
    y += h;
  }
  const empty = !loading && pinned.length === 0 && threads.length === 0;
  const visible = [...pinned, ...threads];
  const all = visible.length > 0 && visible.every((t) => props.marks.has(`${t.account}/${t.id}`)) && (!more || props.marks.size > visible.length);
  const count = props.marks.size;
  const selection = tr(count === 1 ? "{n} seleccionado" : "{n} seleccionados", { n: number(count) });
  const search = useRef<HTMLInputElement>(null);
  // The words it understands: on entering it empty, or with the down arrow.
  const [help, setHelp] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const write = (text: string) => {
    props.onQuery((props.query.trim() ? `${props.query.trimEnd()} ` : "") + text);
    setHelp(false);
    search.current?.focus();
  };
  const options = useRef<HTMLDivElement>(null);
  const [jumping, setJumping] = useState(false);
  const { start } = props.filters;
  const reversed = props.sort?.reversed ?? false;
  const day = start === null ? null : dayOf(start, reversed);
  const onSearch = useRef(props.onSearch);
  onSearch.current = props.onSearch;
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      onSearch.current();
      // Once the list is back, if it was not on screen.
      setTimeout(() => search.current?.focus());
    };
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);
  return (
    <section className={`flex min-h-0 min-w-0 flex-col ${props.wide ? "" : "border-r border-border"}`} aria-label={title}>
      <header data-tauri-drag-region className="border-b border-border bg-header px-[18px] pb-3 pt-3">
        <div data-tauri-drag-region className="flex h-7 items-center">
          {/* Always here: it slides in and out, and coming back from the settings does not replay it. */}
          <div
            inert={!props.collapsed}
            className={`shrink-0 overflow-hidden transition-[width,opacity] ${slide} ${props.collapsed ? "w-[42px]" : "w-0 opacity-0"}`}
          >
            <IconButton label={tr("Mostrar la barra lateral (Ctrl B)")} className={btn.round} onClick={props.onExpand}><PanelLeftOpen size={16} aria-hidden /></IconButton>
          </div>
          {/* The more unread mail there is, the heavier the title. */}
          <h1
            data-tauri-drag-region
            className="min-w-0 flex-1 truncate font-display text-base leading-7 tracking-[-0.02em] transition-[font-weight] duration-[400ms]"
            style={{ fontWeight: Math.round(300 + 450 * (1 - Math.exp(-props.unread / 30))) }}
          >
            {count > 0 ? selection : title}
          </h1>
          <span role="status" className="sr-only">{count > 0 ? selection : ""}</span>
          {/* While selecting it becomes "Cancel", and the filter gives way. */}
          {!props.instead && (
            <button type="button" className="ml-2 inline-flex h-8 shrink-0 items-center rounded-full bg-primary/6 px-3.5 text-[13px] hover:bg-primary/14 disabled:pointer-events-none disabled:opacity-45" disabled={!props.selecting && visible.length === 0} onClick={() => props.onSelecting(!props.selecting)}>{tr(props.selecting ? "Cancelar" : "Seleccionar")}</button>
          )}
          <div ref={options} className={`${btn.group} ml-1`}>
          {/* Results come by date, from the server too. */}
          <ListTools sort={props.sort} filters={props.filters} onSort={props.onSort} onFilters={props.onFilters} gone={!!props.instead || props.selecting || !!props.query.trim()} />
          <Menu
            label={tr("Opciones")}
            icon={<Ellipsis size={16} aria-hidden />}
            align="end"
            groups={[[
              // Where "select all" went from under the search box.
              !props.instead && props.selecting && { label: tr("Seleccionar todo"), Icon: SquareCheck, checked: all, disabled: visible.length === 0 || props.acting, select: () => props.onMarkAll(!all) },
            ], [
              !props.instead && !props.selecting && !props.query.trim() && props.sort?.by === "date" && { label: tr("Saltar a una fecha…"), Icon: CalendarDays, opens: true, select: () => setJumping(true) },
            ], props.scopes, [
              { label: tr("Fotos de contacto"), Icon: CircleUserRound, checked: props.photos, select: () => props.onPhotos(!props.photos) },
              { label: tr("Gestionar cuentas"), Icon: User, select: props.onAccounts },
            ], [
              props.busy === "login" && { label: tr("Cancelar el inicio de sesión"), Icon: X, select: props.onCancelLogin },
            ]]}
          />
          </div>
        </div>
        <SyncStatus busy={props.busy} connected={props.connected} syncEnd={props.syncEnd} syncedAt={props.syncedAt}>
          {props.query.trim() ? tr("En todo el correo") : summary(props.total, props.unread, active(props.filters))}
        </SyncStatus>
        <form
          ref={box}
          role="search"
          className="group/search mt-3 flex h-[34px] items-center gap-3 rounded-full bg-primary/6 px-3 text-subtle-foreground focus-within:bg-primary/14"
          onSubmit={(e) => { e.preventDefault(); props.onSubmit(); }}
        >
          <Search size={16} strokeWidth={1.7} aria-hidden />
          <input
            ref={search}
            type="search"
            aria-label={tr("Buscar en todo el correo")}
            placeholder={tr("Buscar en todo el correo")}
            maxLength={500}
            value={props.query}
            onChange={(e) => { props.onQuery(e.target.value); setHelp(e.target.value === ""); }}
            onFocus={(e) => { if (!props.query && !words.current?.contains(e.relatedTarget)) setHelp(true); }}
            onBlur={(e) => { if (!words.current?.contains(e.relatedTarget)) setHelp(false); }}
            onClick={() => { if (!props.query) setHelp(true); }}
            onKeyDown={(e) => {
              if (e.key !== "ArrowDown") return;
              e.preventDefault();
              if (help) words.current?.querySelector("button")?.focus();
              else setHelp(true);
            }}
            className="min-w-0 flex-1 text-foreground outline-none! placeholder:text-subtle-foreground"
          />
          {props.query && (
            <button type="button" aria-label={tr("Borrar la búsqueda")} title={tr("Borrar la búsqueda")} className="-mr-2 grid size-7 shrink-0 place-items-center rounded-full text-foreground hover:bg-accent" onClick={() => { props.onQuery(""); search.current?.focus(); }}><X size={15} strokeWidth={1.7} aria-hidden /></button>
          )}
        </form>
        {help && <SearchHelp box={box} list={words} onPick={write} onClose={() => setHelp(false)} />}
        {props.notice && <p role="status" className="mt-2 text-xs text-muted-foreground">{props.notice}</p>}
      </header>
      {jumping && options.current && (
        <JumpToDate at={options.current.querySelector<HTMLElement>("button:last-of-type")!} day={day} onPick={(d) => props.onFilters({ ...props.filters, start: startAt(d, reversed) })} onClose={() => setJumping(false)} />
      )}
      {props.instead}
      {day && !props.instead && !props.query.trim() && (
        <p className="flex items-center justify-between gap-2 border-b border-border py-1 pl-[18px] pr-2 text-xs text-muted-foreground">
          <span role="status">{tr("Desde el {date}", { date: shortDate(day.getTime() / 1000, new Date(0)) })}</span>
          <button type="button" className={`${btn.ghost} h-7! text-xs!`} onClick={() => props.onFilters({ ...props.filters, start: null })}>{tr("Volver al principio")}</button>
        </p>
      )}
      <div ref={scroller} className={props.instead ? "hidden" : "min-h-0 flex-1 overflow-y-auto pt-3 [overflow-anchor:none]"} onContextMenuCapture={(e) => { pointer.current = { x: e.clientX, y: e.clientY }; }} onScroll={(e) => {
        if (e.currentTarget.clientHeight === 0) return;
        saved.current = e.currentTarget.scrollTop;
        // In steps shorter than the overscan, or every frame of a scroll would render the list.
        const step = (OVERSCAN / 2) * rowHeight;
        setScrollTop(Math.floor(saved.current / step) * step);
      }}>
        <ul style={{ paddingTop: above, paddingBottom: below }}>
          {(first < 0 ? [] : items.slice(first, last + 1)).map((item) =>
            item === "pinned" ? (
              <li key="pinned" className={section}><Pin size={12} aria-hidden />{tr("Fijadas")}</li>
            ) : item === "rest" ? (
              <li key="rest" aria-hidden className="mb-1.5 mt-1 h-px bg-border" />
            ) : (
              row(item)
            ),
          )}
        </ul>
        {empty && <p className="m-6 text-center text-muted-foreground">{tr("No hay conversaciones.")}</p>}
        {more && (
          <div className="flex justify-center p-3">
            <button className={btn.secondary} disabled={loading} onClick={onMore}>{tr("Cargar más")}</button>
          </div>
        )}
      </div>
      {labelling && (
        <LabelsAt
          x={labelling.x}
          y={labelling.y}
          account={labelling.on[0].account}
          ids={labelling.on.map((t) => t.id)}
          place={props.place}
          onPick={(mailbox, on) => props.onAct(labelling.on, { kind: "label", mailbox, on })}
          onClose={() => setLabelling(null)}
        />
      )}
    </section>
  );
}
