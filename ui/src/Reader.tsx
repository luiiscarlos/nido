import { t, viewName } from "./i18n";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Popover } from "radix-ui";
import { type Action, type FileMessage, type Mailbox, type Message, type View, api } from "./api";
import { longDate, size } from "./format";
import { type Start, forwardAttachedOf, forwardOf, replyAllTo, replyTo, resume } from "./Composer";
import { Archive, ArchiveX, ArrowLeft, Bell, BellOff, ChevronDown, ChevronRight, Copy, Ellipsis, File, FileDown, Flag, FlagOff, FolderInput, Forward, Moon, OctagonAlert, Paperclip, PenLine, Pin, PinOff, Printer, Reply, ReplyAll, Search, SquarePen, Star, StarOff, Sun, Tag, Trash2 } from "lucide-react";
import { Avatar, IconButton, LabelIcon, Menu, MenuAt, type MenuItem, btn } from "./components/ui";
import { useDark } from "./preferences";
import { LabelsAt } from "./LabelMenu";
import { byAddress, mailto, mailtoOf } from "./mailto";
import { smoothWheel } from "./smoothScroll";
import { PrintDialog } from "./PrintDialog";
import { PIECES } from "./Onboarding";
import { type Answer, filing, type Open, restore } from "./ThreadList";

// No scripts, no network, no navigation: only what `sanitize_html` left. `allow-same-origin` (without
// scripts) lets us read the height to fit the frame; it cannot run anything.
// NEVER add `allow-scripts` next to `allow-same-origin`: the frame would then have the app's origin.
const frameHead = (images: boolean, style: string) =>
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'${images ? "; img-src https:" : ""}"><style>${style}</style>`;

// A message without colours of its own takes the theme's; one that has them keeps them, on a light page.
const frameStyle = (dark: boolean, ownColors: boolean) => {
  const [text, link, page] = dark && !ownColors ? ["#ececec", "#82a7cc", "transparent"] : ["#1a1a1a", "#2a5db0", ownColors ? "#ffffff" : "transparent"];
  return (
    // The frame is see-through only if its colour scheme is the one of the window.
    `:root{color-scheme:${dark ? "dark" : "light"}}html{overflow:hidden;background:${page}}` +
    // What is wider than the reader scrolls sideways here: the frame itself never scrolls.
    `body{margin:0;font:14px/1.5 system-ui,sans-serif;color:${text};padding:${ownColors ? 16 : 0}px;overflow-x:auto;overflow-y:hidden;overflow-wrap:anywhere}` +
    `a{color:${link}}table,img{max-width:100%}img{height:auto}a[data-address]{color:inherit;text-decoration:none}a[data-address]:hover{text-decoration:underline}`
  );
};

/** A link that was pressed, and where it is in the window. */
interface Link {
  url: string;
  /** The address it is written as; empty in a link of the message, which can show anything. */
  text: string;
  at: DOMRect;
}
/** `null`: something else was pressed. */
type OnLink = (link: Link | null) => void;

/** Turns the addresses in the text of a message into links. The nodes are made here, so nothing in the text is read as HTML. Returns the links it made. */
function linkAddresses(doc: Document) {
  const made = new Set<Element>();
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) if (walker.currentNode.nodeValue!.includes("@") && !walker.currentNode.parentElement!.closest("a,style")) texts.push(walker.currentNode as Text);
  for (const text of texts) {
    const pieces = byAddress(text.data);
    if (pieces.length === 1) continue;
    text.replaceWith(...pieces.map((piece, i) => {
      if (i % 2 === 0) return piece;
      const link = doc.createElement("a");
      link.href = mailtoOf(piece);
      link.dataset.address = "";
      link.textContent = piece;
      made.add(link);
      return link;
    }));
  }
  return made;
}

/** A text whose addresses can be pressed. Links and not buttons, so that they can be selected with the rest. */
function Addresses({ text, onLink }: { text: string; onLink: OnLink }) {
  return byAddress(text).map((piece, i) =>
    i % 2 === 0 ? piece : (
      <a
        key={i}
        href={mailtoOf(piece)}
        draggable={false}
        aria-haspopup="menu"
        className="underline-offset-3 hover:text-foreground hover:underline"
        onClick={(e) => { e.preventDefault(); onLink({ url: mailtoOf(piece), text: piece, at: e.currentTarget.getBoundingClientRect() }); }}
        onAuxClick={(e) => e.preventDefault()}
      >
        {piece}
      </a>
    ),
  );
}

/** `flipped`: with the app in dark, the other way round: a light page, or the light page of the message darkened. */
function HtmlBody({ html, images, ownColors, flipped, onLink }: { html: string; images: boolean; ownColors: boolean; flipped: boolean; onLink: OnLink }) {
  const dark = useDark();
  // White comes out as the background of the app. The pictures are turned back inside.
  const turned = ownColors && flipped ? "invert(.9) hue-rotate(180deg)" : undefined;
  const style = frameStyle(dark, ownColors || flipped) + (turned ? "img{filter:invert(1) hue-rotate(180deg)}" : "");
  // Without `style`: a new document would ask the sender for the pictures again. It is changed in the one already there.
  const source = useMemo(() => frameHead(images, style) + html, [html, images]);
  const frame = useRef<HTMLIFrameElement>(null);
  // The first one is ours: the ones of the message were taken out.
  const paint = useRef(() => {});
  paint.current = () => { const ours = frame.current?.contentDocument?.querySelector("style"); if (ours) ours.textContent = style; };
  useEffect(() => paint.current(), [style]);
  // The frame listens from its load on: it has to reach the latest one.
  const latest = useRef(onLink);
  latest.current = onLink;
  const [height, setHeight] = useState(120);
  const [ready, setReady] = useState(false);
  const observer = useRef<ResizeObserver | null>(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  return (
    <iframe
      ref={frame}
      title={t("Contenido del mensaje")}
      sandbox="allow-same-origin"
      scrolling="no"
      referrerPolicy="no-referrer"
      srcDoc={source}
      className={`block w-full transition-opacity duration-[120ms] motion-reduce:transition-none ${ready ? "opacity-100" : "opacity-0"}`}
      style={{ height, colorScheme: dark ? "dark" : "light", filter: turned }}
      onLoad={(e) => {
        setReady(true);
        const frame = e.currentTarget;
        const doc = frame.contentDocument;
        if (!doc) return;
        // It may have changed while this was loading.
        paint.current();
        const made = linkAddresses(doc);
        // Links never navigate the frame: the person is asked and they open outside.
        const follow = (event: MouseEvent) => {
          const link = (event.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
          if (!link) return;
          event.preventDefault();
          const box = frame.getBoundingClientRect();
          const { x, y, width, height } = link.getBoundingClientRect();
          latest.current({ url: link.href, text: made.has(link) ? link.textContent : "", at: new DOMRect(box.x + x, box.y + y, width, height) });
        };
        doc.addEventListener("pointerdown", () => latest.current(null));
        doc.addEventListener("click", follow);
        doc.addEventListener("auxclick", follow);
        // The window does not see what happens in here.
        doc.addEventListener("wheel", (event) => smoothWheel(event, frame), { passive: false });
        doc.addEventListener("contextmenu", (event) => event.preventDefault());
        // Plus the sideways scroll bar, when there is one.
        const fit = () => setHeight(doc.body.scrollHeight + doc.body.offsetHeight - doc.body.clientHeight);
        // Follows the content (fonts and tables settle after the load).
        observer.current?.disconnect();
        observer.current = new ResizeObserver(fit);
        observer.current.observe(doc.body);
        fit();
      }}
    />
  );
}

/** Where a message is: its account, or the number of its file (`FileMessage.n`). */
type Source = string | number;

function Attachments({ account, m }: { account: Source; m: Message }) {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (m.attachments.length === 0) return null;
  const save = (index: number) => {
    setBusy(true);
    setStatus(null);
    (typeof account === "number" ? api.saveFromFile(account, index) : api.saveAttachment(account, m.id, index))
      .then((name) => setStatus(t("Guardado en Descargas: {name}", { name })))
      .catch((e) => setStatus(String(e)))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <ul className="mt-3.5 flex flex-col gap-2">
        {m.attachments.map((a, i) => (
          <li key={i} className="flex items-center gap-3 rounded-xl bg-header py-2 pl-3.5 pr-2">
            <File size={18} strokeWidth={1.7} className="shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px]" title={a.name || t("(sin nombre)")}>{a.name || t("(sin nombre)")}</span>
              <span className="block truncate text-xs text-subtle-foreground">{a.kind} · {size(a.size)}</span>
            </span>
            <button className={btn.secondary} disabled={busy} onClick={() => save(i)}>{t("Descargar")}</button>
          </li>
        ))}
      </ul>
      {status && <p role="status" className="mt-2 text-xs text-muted-foreground">{status}</p>}
    </>
  );
}

/** `m`: `initial`, or the whole message once it is here (`setM`). */
function Body({ account, initial, m, setM, flipped, onLink }: { account: Source; initial: Message; m: Message; setM: (m: Message) => void; flipped: boolean; onLink: OnLink }) {
  const [images, setImages] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const showImages = () =>
    (typeof account === "number" ? api.filePictures(account) : api.messageBody(account, initial.id, true))
      .then((full) => {
        setM(full);
        setImages(true);
      })
      .catch((e) => setImageError(String(e)));
  // A file is always whole.
  const missing = typeof account === "string" && initial.html === null && initial.text === null;
  const [state, setState] = useState<"loading" | "done" | string>(missing ? "loading" : "done");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!missing || typeof account === "number") return;
    let active = true;
    setState("loading");
    api
      .messageBody(account, initial.id)
      .then((full) => {
        if (!active) return;
        setM(full);
        setState("done");
      })
      .catch((e) => active && setState(String(e)));
    return () => {
      active = false;
    };
  }, [account, initial.id, missing, attempt]);

  if (state !== "done")
    return (
      <>
        <p className="text-muted-foreground">{m.snippet}</p>
        {state === "loading" ? (
          <p className="my-2 text-[13px] text-muted-foreground">{t("Descargando el mensaje…")}</p>
        ) : (
          <p role="alert">
            {state} <button className={btn.secondary} onClick={() => setAttempt((n) => n + 1)}>{t("Reintentar")}</button>
          </p>
        )}
      </>
    );
  return (
    <>
      {m.blockedImages && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-header py-2 pl-3.5 pr-2 text-[13px] text-muted-foreground">
          {t("Imágenes remotas bloqueadas: al cargarlas, el remitente puede saber que has abierto el correo.")}
          <button className={`${btn.secondary} shrink-0 text-foreground`} onClick={showImages}>{t("Cargar imágenes")}</button>
        </div>
      )}
      {imageError && <p role="alert">{imageError}</p>}
      {m.html ? <HtmlBody html={m.html} images={images} ownColors={m.ownColors} flipped={flipped} onLink={onLink} /> : <pre data-theme={flipped ? "light" : undefined} className={`${flipped ? "bg-background p-4 text-foreground" : ""} whitespace-pre-wrap font-sans leading-normal [overflow-wrap:anywhere]`}>{m.text && <Addresses text={m.text} onLink={onLink} />}</pre>}
      <Attachments account={account} m={m} />
    </>
  );
}

interface ToolbarProps {
  open: Open | null;
  /** Conversations ticked in the list: the actions are for them, not for the open one. */
  marked: Open[];
  /** An action from the list or from the menu of a message is running. */
  acting: boolean;
  onChanged: (next: Open | null) => void;
  /** An action for the ticked ones. */
  onBatch: (action: Action) => void;
  /** Starts an answer to the latest message; `null` while something is being written. */
  onAnswer: ((kind: Answer) => void) | null;
  /** An action that closes the conversation waits until what is being written under it is safe. */
  onLeave: (go: () => void) => void;
}

export function Toolbar({ open, marked, acting, onChanged, onBatch, onAnswer, onLeave }: ToolbarProps) {
  const [targets, setTargets] = useState<Mailbox[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // The labels, where the menu they are chosen from was.
  const [labelling, setLabelling] = useState<{ x: number; y: number } | null>(null);
  const last = useRef<HTMLDivElement>(null);
  const batch = marked.length > 0;
  const on = batch ? marked : open ? [open] : [];
  // "Move to" needs one account: its mailboxes.
  const account = on.length > 0 && on.every((t) => t.account === on[0].account) ? on[0].account : undefined;
  useEffect(() => {
    setTargets([]);
    if (account) api.moveTargets(account).then(setTargets).catch((e) => setMessage(String(e)));
  }, [account]);

  const run = async (action: Action, next: (o: Open) => Open | null) => {
    if (on.length === 0) return;
    if (batch) return onBatch(action);
    setBusy(true);
    setMessage(null);
    try {
      const [one] = on;
      const synced = await api.act(one.account, one.id, action, one.place);
      if (!synced) setMessage(t("Hecho en Gmail. Se verá aquí tras sincronizar."));
      onChanged(synced ? next(one) : one);
    } catch (e) {
      setMessage(String(e));
      // It may have been applied to some of its messages.
      onChanged(open);
    } finally {
      setBusy(false);
    }
  };
  const off = busy || acting || on.length === 0;
  const place = on[0]?.place ?? null;
  const back = place ? restore[place] : filing(on) === "restore" ? restore.archive : null;
  const allStarred = on.length > 0 && on.every((t) => t.starred);
  const allFlagged = on.length > 0 && on.every((t) => t.flagged);
  const icon = { size: 16, strokeWidth: 1.6, "aria-hidden": true } as const;
  const close = () => null;
  const put = (action: Action) => onLeave(() => void run(action, close));
  return (
    <div data-tauri-drag-region className="relative flex h-full min-w-0 flex-1">
    {/* Scrolls sideways when the window is too narrow for every action, instead of overlapping. */}
    <div data-tauri-drag-region className="flex h-full min-w-0 flex-1 items-center justify-center-safe gap-2 overflow-x-auto [scrollbar-width:none] [&>*]:shrink-0" role="toolbar" aria-label={t("Acciones de la conversación")}>
      {!batch && (
        <div className={btn.group}>
          <IconButton label={t("Responder")} disabled={off || !onAnswer} onClick={() => onAnswer?.("reply")}><Reply {...icon} /></IconButton>
          <IconButton label={t("Responder a todos")} disabled={off || !onAnswer} onClick={() => onAnswer?.("replyAll")}><ReplyAll {...icon} /></IconButton>
          <IconButton label={t("Reenviar")} disabled={off || !onAnswer} onClick={() => onAnswer?.("forward")}><Forward {...icon} /></IconButton>
        </div>
      )}
      <div className={btn.group}>
      {back ? (
        <IconButton label={t(back.label)} disabled={off} onClick={() => put({ kind: "restore" })}><back.Icon {...icon} /></IconButton>
      ) : (
        <IconButton label={t("Archivar")} disabled={off || filing(on) === null} onClick={() => put({ kind: "archive" })}><Archive {...icon} /></IconButton>
      )}
      {place !== "trash" && <IconButton label={t("Mover a la papelera")} disabled={off} onClick={() => put({ kind: "trash" })}><Trash2 {...icon} /></IconButton>}
      {place !== "spam" && <IconButton label={t("Mover a correo no deseado")} disabled={off} onClick={() => put({ kind: "spam" })}><ArchiveX {...icon} /></IconButton>}
      </div>
      <div className={btn.group}>
      <Menu
        label={t("Mover a")}
        icon={<FolderInput {...icon} />}
        disabled={off || targets.length === 0}
        heading
        groups={[targets.map((x) => ({ label: viewName(x), select: () => put({ kind: "move", mailbox: x.id }) }))]}
      />
      </div>
      <div ref={last} className={btn.group}>
      {allFlagged ? (
        <IconButton label={t("Quitar bandera")} disabled={off || place !== null} onClick={() => run({ kind: "unflag" }, (o) => ({ ...o, flagged: false }))}><FlagOff {...icon} /></IconButton>
      ) : (
        <IconButton label={t("Marcar con bandera")} disabled={off || place !== null} onClick={() => run({ kind: "flag" }, (o) => ({ ...o, flagged: true }))}><Flag {...icon} /></IconButton>
      )}
      <Menu
        label={t("Más opciones")}
        icon={<ChevronDown {...icon} />}
        disabled={off}
        groups={[[
          allStarred
            ? { label: t("Quitar estrella"), Icon: StarOff, select: () => void run({ kind: "unstar" }, (o) => ({ ...o, starred: false })) }
            : { label: t("Destacar"), Icon: Star, select: () => void run({ kind: "star" }, (o) => ({ ...o, starred: true })) },
          // Where the menu was (240 px wide, centred on its button of 36).
          { label: t("Etiquetar como…"), Icon: Tag, disabled: !account, opens: true, select: () => {
            const box = last.current?.getBoundingClientRect();
            if (box) setLabelling({ x: box.right - 18 - 120, y: box.bottom });
          } },
          place !== "spam" && { label: t("Marcar como spam"), Icon: OctagonAlert, select: () => put({ kind: "spam" }) },
        ]]}
      />
      </div>
    </div>
      {labelling && account && (
        <LabelsAt
          {...labelling}
          account={account}
          ids={on.map((t) => t.id)}
          place={place}
          onPick={(mailbox, add) => run({ kind: "label", mailbox, on: add }, (o) => o)}
          onClose={() => setLabelling(null)}
        />
      )}
      {message && (
        <span role="status" className="absolute left-1/2 top-[58px] z-10 max-w-md -translate-x-1/2 rounded-xl border border-input bg-popover px-3 py-1.5 text-xs text-muted-foreground shadow-md">
          {message}
        </span>
      )}
    </div>
  );
}

/** Under the address that was pressed. It is written on top unless what was pressed is the address itself. */
function AddressMenu({ link, start, onCompose, onSearch, onNote, onClose }: { link: Link; start: Start; onClose: () => void } & Pick<Props, "onCompose" | "onSearch" | "onNote">) {
  // Everyone it would write to: a link can carry more than it seems.
  const all = `${start.to}${start.cc ?? ""}`.split(", ").filter(Boolean);
  const address = all.join(", ");
  return (
    <MenuAt
      at={link.at}
      label={address}
      heading={link.text !== address}
      onClose={onClose}
      groups={[[
        { label: t("Copiar la dirección"), Icon: Copy, select: () => void navigator.clipboard.writeText(address).then(() => onNote(t("Dirección copiada")), () => onNote(t("No se pudo copiar la dirección"))) },
        all.length === 1 && { label: t("Buscar"), Icon: Search, select: () => onSearch(address) },
        { label: t("Escribir"), Icon: SquarePen, select: () => onCompose(start) },
      ]]}
    />
  );
}

/** Over the link that was pressed: where it really goes, whole, and the button that opens it. */
function LinkMenu({ link, onClose }: { link: Link; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const place = useRef({ getBoundingClientRect: () => link.at });
  // Radix only gives the focus back to a trigger of its own.
  const [before] = useState(() => document.activeElement);
  const box = useRef<HTMLDivElement>(null);
  // It would stay where the link was.
  useEffect(() => {
    const scrolled = (e: Event) => { if (!(e.target instanceof Node && box.current?.contains(e.target))) onClose(); };
    window.addEventListener("scroll", scrolled, true);
    return () => window.removeEventListener("scroll", scrolled, true);
  }, []);
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={place} />
      <Popover.Portal>
        <Popover.Content
          ref={box}
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          aria-label={t("Abrir el enlace en el navegador")}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (before instanceof HTMLElement) before.focus({ preventScroll: true });
          }}
          className="z-50 max-w-[420px] rounded-xl border border-border bg-popover py-1.5 pl-3.5 pr-1.5 text-[13px] text-foreground shadow-lg"
        >
          <div className="flex items-center gap-3">
            <span className="max-h-40 min-w-0 select-text overflow-y-auto [overflow-wrap:anywhere]">{link.url}</span>
            <button type="button" className={`${btn.soft} shrink-0 px-3.5! text-foreground!`} onClick={() => api.openLink(link.url).then(onClose, (e) => setError(String(e)))}>{t("Abrir")}</button>
          </div>
          {error && <p role="alert" className="py-1.5">{error}</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Holds a form drawn elsewhere (`main.tsx`), so that changing its place does not start it again. */
export function Slot({ host, className }: { host: HTMLElement; className: string }) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    place.current!.append(host);
    // Moving it lets go of the focus; a form that is only now being drawn takes it by itself.
    if (!host.contains(document.activeElement)) (host.querySelector<HTMLElement>("input[data-primary]:required") ?? host.querySelector<HTMLElement>("[role=textbox]"))?.focus();
  }, [host]);
  // With braces: the browser may give a promise back, and an effect cannot return one.
  useEffect(() => { place.current!.scrollIntoView({ block: "nearest" }); }, [host]);
  return <div ref={place} className={className} />;
}

interface Props {
  open: Open | null;
  /** Icons in place of the initials of the senders that have one. */
  photos: boolean;
  /** The mailboxes of every account, for the names of the labels. */
  boxes: View[];
  /** Changes after every action: the labels may be others. */
  stamp: number;
  acting: boolean;
  /** An action on the whole open conversation. */
  onAct: (action: Action) => void;
  onCompose: (start: Start) => void;
  onSearch: (text: string) => void;
  /** Says something for a while. */
  onNote: (text: string) => void;
  /** What it says with nothing open. */
  idle: { title: string; note?: string };
  /** The form of the answer to this conversation, which goes under it. */
  reply: HTMLElement | null;
  /** Back to the list, when the reader is in its place. */
  onBack?: () => void;
}

const empty = "grid flex-1 place-items-center font-display text-[22px] font-light text-muted-foreground";
const page = "px-1.5 pb-6 pt-1.5 group-data-[pane=hidden]/mail:px-[max(6px,calc((100%-880px)/2))]";

function Idle({ title, note }: Props["idle"]) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center-safe overflow-y-auto px-6 text-center">
      <svg viewBox="4 6 56 52" className="mb-5 w-[72px] shrink-0 opacity-28" aria-hidden>
        {PIECES.map((p) => <path key={p.d} d={p.d} fill="currentColor" className={p.tone} />)}
      </svg>
      <p className="max-w-full font-display text-[22px] font-light leading-7 [overflow-wrap:anywhere]">{title}</p>
      {note && <p className="mt-1.5 text-[13px] text-muted-foreground">{note}</p>}
    </div>
  );
}

const sender = (from: string) => from.replace(/\s*<[^<>]*>$/, "") || from;
const addressOf = (from: string) => /<([^<>]*)>$/.exec(from)?.[1] ?? (from.includes("@") ? from : "");

interface MessageProps {
  account: Source;
  m: Message;
  /** "Contact photos" is on. */
  icons?: boolean;
  /** What its menu offers for the whole conversation. */
  actions: (MenuItem | false)[][];
  acting: boolean;
  /** Not for the latest message: it is always open. */
  onFold?: () => void;
  onCompose: (start: Start) => void;
  onLink: OnLink;
}

function MessageView({ account, m, icons, actions, acting, onFold, onCompose, onLink }: MessageProps) {
  const [details, setDetails] = useState(false);
  const [full, setFull] = useState(m);
  // Only in dark, where a message can be hard to read either way. For this message, while it is open.
  const dark = useDark();
  const [flip, setFlip] = useState(false);
  const flipped = dark && flip;
  const here = full.html !== null || full.text !== null;
  const print = here && { label: t("Imprimir…"), Icon: Printer, opens: true, select: () => setPrinting(true) };
  const [printing, setPrinting] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const download = typeof account === "string" && { label: t("Descargar como .eml"), Icon: FileDown, select: () => {
    setSaved(t("Descargando el mensaje…"));
    setError(null);
    api.saveAttachment(account, m.id, null).then((name) => setSaved(t("Guardado en Descargas: {name}", { name })), (e) => { setSaved(null); setError(String(e)); });
  } };
  const look = dark && here && {
    ...(full.ownColors === flipped ? { label: t("Ver con fondo claro"), Icon: Sun } : { label: t("Ver con fondo oscuro"), Icon: Moon }),
    select: () => setFlip(!flip),
  };
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const edit = () => {
    if (typeof account === "number") return;
    setOpening(true);
    setError(null);
    resume(account, m).then(onCompose, (e) => setError(String(e))).finally(() => setOpening(false));
  };
  // Not from a file: there is no conversation, and its addresses may be made up.
  const answers: (MenuItem | false)[] = typeof account === "number" || m.draft ? [] : [
    { label: t("Responder"), Icon: Reply, select: () => void replyTo(account, m).then(onCompose) },
    m.replyAll !== null && { label: t("Responder a todos"), Icon: ReplyAll, select: () => void replyAllTo(account, m).then(onCompose) },
    { label: t("Reenviar"), Icon: Forward, select: () => onCompose(forwardOf(account, m)) },
    { label: t("Reenviar como adjunto"), Icon: Paperclip, select: () => onCompose(forwardAttachedOf(account, m)) },
  ];
  return (
    <>
      <header className="mb-4 flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="flex min-w-[220px] flex-1 items-start gap-3">
        <Avatar from={m.from} photo={m.photo} logo={icons ? m.logo : null} kind={icons ? m.kind : null} className="mt-[1.5px] size-9 text-[14px]" />
        <div className="min-w-0 flex-1 text-[13px] leading-[19.5px]">
          <button className="flex max-w-full items-center gap-1 text-left font-semibold" aria-expanded={details} onClick={() => setDetails((d) => !d)}>
            <span className={details ? "[overflow-wrap:anywhere]" : "truncate"}>{sender(m.from)}</span>
            <ChevronRight size={14} aria-hidden className={`shrink-0 text-subtle-foreground transition-transform duration-200 motion-reduce:transition-none ${details ? "rotate-90" : ""}`} />
          </button>
          {details && addressOf(m.from) && <div className="text-subtle-foreground [overflow-wrap:anywhere]"><Addresses text={addressOf(m.from)} onLink={onLink} /></div>}
          {m.to.length > 0 && (
            <div className={`text-subtle-foreground [overflow-wrap:anywhere] ${details ? "" : "truncate"}`}><Addresses text={t("Para: {people}", { people: m.to.join(", ") })} onLink={onLink} /></div>
          )}
          {details && <div className="text-subtle-foreground first-letter:uppercase">{longDate(m.date, "exact")}</div>}
        </div>
        </div>
        {/* Goes under the sender when there is no room for both. */}
        <div className="flex h-[39px] items-center gap-3">
        <time className="text-[13px] tabular-nums text-subtle-foreground">{longDate(m.date)}</time>
        {m.draft && typeof account === "string" && <button className={`${btn.secondary} shrink-0`} disabled={opening} onClick={edit}><PenLine size={15} aria-hidden />{t("Seguir escribiendo")}</button>}
        <Menu
          label={t("Más acciones")}
          align="end"
          className={`${btn.round} shrink-0`}
          disabled={acting}
          icon={<Ellipsis size={16} aria-hidden />}
          groups={[answers, [look, print, download], ...actions]}
        />
        {onFold && <IconButton label={t("Plegar el mensaje")} aria-expanded className={`${btn.icon} shrink-0 text-subtle-foreground`} onClick={onFold}><ChevronDown size={14} aria-hidden /></IconButton>}
        </div>
      </header>
      {error && <p role="alert" className="pb-3 text-[13px]">{error}</p>}
      {printing && <PrintDialog m={full} onDone={setSaved} onClose={() => setPrinting(false)} />}
      {saved && <p role="status" className="pb-3 text-[13px] text-muted-foreground">{saved}</p>}
      <Body account={account} initial={m} m={full} setM={setFull} flipped={flipped} onLink={onLink} />
    </>
  );
}

export function Reader({ open, photos, boxes, stamp, acting, onAct, onCompose, onSearch, onNote, idle, reply, onBack }: Props) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  // Older read messages start folded; the latest and the unread ones start open.
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<Link | null>(null);
  // What was just folded or opened: its button is gone, so focus moves to what took its place.
  const [turned, setTurned] = useState<{ id: string } | null>(null);
  useEffect(() => {
    if (turned) document.querySelector<HTMLElement>(`[id="msg-${turned.id}"] button,[aria-controls="msg-${turned.id}"]`)?.focus();
  }, [turned]);
  const account = open?.account;
  const id = open?.id;
  const latest = open?.message;
  const place = open?.place ?? null;

  useEffect(() => {
    setMessages(null);
    setError(null);
    if (!account || !id || !latest) return;
    let active = true; // an answer for a conversation that is no longer open is dropped
    api
      .thread(account, id, place)
      // A search result from the server may not be in the local copy.
      .then((m) => (m.length > 0 ? m : api.messageBody(account, latest).then((one) => [one])))
      .then((m) => {
        if (!active) return;
        setFolded(new Set(m.slice(0, -1).filter((x) => !x.unread).map((x) => x.id)));
        setMessages(m);
      })
      .catch((e) => active && setError(String(e)));
    return () => {
      active = false;
    };
  }, [account, id, latest, place]);

  // Only the labels: the rest of what is on screen stays as it is.
  useEffect(() => {
    if (!stamp || !account || !id) return;
    let active = true;
    api
      .thread(account, id, place)
      .then((fresh) => {
        if (!active) return;
        const now = new Map(fresh.map((m) => [m.id, m.mailboxes]));
        setMessages((ms) => ms && ms.map((m) => ({ ...m, mailboxes: now.get(m.id) ?? m.mailboxes })));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // Not on opening: the effect above has just read them.
  }, [stamp]);

  // In the margin of the subject. Also while there is none.
  const back = onBack && <IconButton label={t("Volver a la lista")} className={`${btn.round} absolute left-0.5 top-[27px]`} onClick={onBack}><ArrowLeft size={16} aria-hidden /></IconButton>;
  if (!open) return <Idle {...idle} />;
  if (error || !messages)
    return (
      <div className={`flex min-h-0 flex-1 flex-col overflow-y-auto ${page}`}>
        <div className="relative">{back}</div>
        {error ? <p role="alert" className={`px-10 text-[13px] ${back ? "pt-[34px]" : "pt-3"}`}>{error}</p> : <p className={`${empty} [animation:page-in_200ms_200ms_backwards]`}>{t("Cargando…")}</p>}
        {error && reply && <Slot host={reply} className="px-10 pt-2" />}
      </div>
    );

  const last = messages[messages.length - 1];
  const writeTo = link && mailto(link.url, open.account);
  const labels = boxes.filter((b) => messages.some((m) => m.mailboxes.includes(b.id)));
  const actions: (MenuItem | false)[][] = [
    [
      !open.place &&
        (open.pinned
          ? { label: t("Desfijar"), Icon: PinOff, select: () => onAct({ kind: "unpin" }) }
          : { label: t("Fijar arriba"), Icon: Pin, select: () => onAct({ kind: "pin" }) }),
      !open.place &&
        (open.flagged
          ? { label: t("Quitar bandera"), Icon: FlagOff, select: () => onAct({ kind: "unflag" }) }
          : { label: t("Marcar con bandera"), Icon: Flag, select: () => onAct({ kind: "flag" }) }),
      !open.place &&
        (open.muted
          ? { label: t("Dejar de silenciar"), Icon: Bell, select: () => onAct({ kind: "unmute" }) }
          : { label: t("Silenciar"), Icon: BellOff, select: () => onAct({ kind: "mute" }) }),
    ],
    [open.place !== "trash" && { label: t("Mover a la papelera"), Icon: Trash2, select: () => onAct({ kind: "trash" }) }],
  ];
  return (
    <article key={`${open.account}/${open.id}`} className={`min-h-0 flex-1 overflow-y-auto [animation:page-in_220ms_var(--ease-nido)] ${page}`}>
      <header className="relative flex flex-wrap items-center gap-x-3.5 gap-y-2 border-b border-border px-10 pb-[18px] pt-[26px] group-data-[pane=bottom]/mail:pt-3.5">
        {back}
        <h2 className="text-balance font-display text-[30px] font-[560] leading-[1.12] [overflow-wrap:anywhere] group-data-[pane=bottom]/mail:text-2xl">{last?.subject || t("(sin asunto)")}</h2>
        {labels.length > 0 && (
          <ul className="flex min-w-0 flex-wrap gap-1.5" aria-label={t("Etiquetas")}>
            {labels.map((b) => (
              <li key={b.id} title={viewName(b)} className="flex max-w-60 items-center gap-1.5 rounded-full bg-muted px-3 text-[11.5px] leading-6 text-muted-foreground">
                {b.color && <LabelIcon color={b.color} size={12} className="shrink-0" />}
                <span className="truncate">{viewName(b)}</span>
              </li>
            ))}
          </ul>
        )}
      </header>
      {messages.map((m) =>
        folded.has(m.id) ? (
          <button
            key={m.id}
            className="flex w-full items-center gap-3 border-b border-border px-10 py-3 text-left text-[13px] text-subtle-foreground hover:bg-accent/50"
            aria-expanded={false}
            aria-controls={`msg-${m.id}`}
            onClick={() => {
              setFolded((f) => new Set([...f].filter((x) => x !== m.id)));
              setTurned({ id: m.id });
            }}
          >
            <span className="max-w-[200px] shrink-0 truncate font-semibold">{sender(m.from)}</span>
            <span className="min-w-0 flex-1 truncate">{m.snippet}</span>
            <time className="shrink-0 tabular-nums">{longDate(m.date)}</time>
            <span aria-hidden className="grid w-8 shrink-0 place-items-center"><ChevronRight size={14} /></span>
          </button>
        ) : (
          <section key={m.id} id={`msg-${m.id}`} className={`px-10 py-3.5 ${m === last ? "" : "border-b border-border"}`}>
            <MessageView account={open.account} m={m} icons={photos} actions={actions} acting={acting} onFold={m === last ? undefined : () => { setFolded((f) => new Set([...f, m.id])); setTurned({ id: m.id }); }} onCompose={onCompose} onLink={(link) => { const start = link && mailto(link.url, open.account); if (start && !start.to) onCompose(start); else setLink(link); }} />
          </section>
        ),
      )}
      {reply ? (
        <Slot host={reply} className="px-10 pt-2" />
      ) : last && !last.draft && (
        <button
          className="mx-10 mt-4 flex w-[calc(100%-80px)] items-center gap-2 border-t border-dashed border-border pt-4 text-left text-[13px] text-subtle-foreground hover:text-foreground"
          onClick={() => void replyTo(open.account, last).then(onCompose)}
        >
          <Reply size={15} aria-hidden />{t("Escribe una respuesta…")}
        </button>
      )}
      {link && (writeTo
        ? <AddressMenu link={link} start={writeTo} onCompose={onCompose} onSearch={onSearch} onNote={onNote} onClose={() => setLink(null)} />
        : <LinkMenu key={`${link.url}/${link.at.y}`} link={link} onClose={() => setLink(null)} />)}
    </article>
  );
}

type FileProps = Pick<Props, "onCompose" | "onSearch" | "onNote"> & {
  file: FileMessage;
  /** The account that writes to its addresses. */
  account: string;
  onClose: () => void;
};

/** A message opened from a file: only to be read. */
export function FileReader({ file, account, onCompose, onSearch, onNote, onClose }: FileProps) {
  const [link, setLink] = useState<Link | null>(null);
  const writeTo = link && mailto(link.url, account);
  return (
    <article className={`min-h-0 flex-1 overflow-y-auto [animation:page-in_220ms_var(--ease-nido)] ${page}`}>
      <header className="border-b border-border px-10 pb-[18px] pt-[26px] group-data-[pane=bottom]/mail:pt-3.5">
        <h2 className="text-balance font-display text-[30px] font-[560] leading-[1.12] [overflow-wrap:anywhere] group-data-[pane=bottom]/mail:text-2xl">{file.message.subject || t("(sin asunto)")}</h2>
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-header py-2 pl-3.5 pr-2 text-[13px] text-muted-foreground">
          <span className="min-w-0 [overflow-wrap:anywhere]">{t("Archivo {name}. No está en tu correo, y Nido no puede saber si quien dice enviarlo es quien lo escribió.", { name: file.name })}</span>
          <button className={`${btn.secondary} shrink-0 text-foreground`} onClick={onClose}>{t("Cerrar el archivo")}</button>
        </div>
      </header>
      <section className="px-10 py-3.5">
        <MessageView account={file.n} m={file.message} actions={[]} acting={false} onCompose={onCompose} onLink={setLink} />
      </section>
      {link && (writeTo?.to
        ? <AddressMenu link={link} start={writeTo} onCompose={onCompose} onSearch={onSearch} onNote={onNote} onClose={() => setLink(null)} />
        : <LinkMenu key={`${link.url}/${link.at.y}`} link={link} onClose={() => setLink(null)} />)}
    </article>
  );
}
