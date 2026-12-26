import { t, viewName } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { type Action, type Mailbox, type Message, type View, api } from "./api";
import { longDate, size } from "./format";
import { type Start, forwardAttachedOf, forwardOf, replyAllTo, replyTo, resume } from "./Composer";
import { Bell, BellOff, Archive, ChevronDown, ChevronRight, Ellipsis, File, FolderInput, Forward, Mail, MailOpen, OctagonAlert, Paperclip, PenLine, Pin, PinOff, Reply, ReplyAll, Star, StarOff, Trash2, X } from "lucide-react";
import { Confirm, IconButton, Menu, type MenuItem, btn } from "./components/ui";
import { useDark } from "./preferences";
import { LabelMenu } from "./LabelMenu";
import { mailto } from "./mailto";
import { filing, type Open, restore } from "./ThreadList";

// No scripts, no network, no navigation: only what `sanitize_html` left. `allow-same-origin` (without
// scripts) lets us read the height to fit the frame; it cannot run anything.
// NEVER add `allow-scripts` next to `allow-same-origin`: the frame would then have the app's origin.
// A message without colours of its own takes the theme's; one that has them keeps them, on a light page.
const frameHead = (images: boolean, dark: boolean, ownColors: boolean) => {
  const [text, link, page] = dark && !ownColors ? ["#ececec", "#82a7cc", "transparent"] : ["#1a1a1a", "#2a5db0", ownColors ? "#ffffff" : "transparent"];
  return (
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'${images ? "; img-src https:" : ""}">` +
    // The frame is see-through only if its colour scheme is the one of the window.
    `<style>:root{color-scheme:${dark ? "dark" : "light"}}html{overflow:hidden;background:${page}}` +
    // What is wider than the reader scrolls sideways here: the frame itself never scrolls.
    `body{margin:0;font:14px/1.5 system-ui,sans-serif;color:${text};padding:${ownColors ? 16 : 0}px;overflow-x:auto;overflow-y:hidden;overflow-wrap:anywhere}` +
    `a{color:${link}}table,img{max-width:100%}img{height:auto}</style>`
  );
};

function HtmlBody({ html, images, ownColors, onLink }: { html: string; images: boolean; ownColors: boolean; onLink: (url: string) => void }) {
  const dark = useDark();
  const [height, setHeight] = useState(120);
  const [ready, setReady] = useState(false);
  const observer = useRef<ResizeObserver | null>(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  return (
    <iframe
      title={t("Contenido del mensaje")}
      sandbox="allow-same-origin"
      scrolling="no"
      referrerPolicy="no-referrer"
      srcDoc={frameHead(images, dark, ownColors) + html}
      className={`block w-full transition-opacity duration-[120ms] motion-reduce:transition-none ${ready ? "opacity-100" : "opacity-0"}`}
      style={{ height, colorScheme: dark ? "dark" : "light" }}
      onLoad={(e) => {
        setReady(true);
        const doc = e.currentTarget.contentDocument;
        if (!doc) return;
        // Links never navigate the frame: the person is asked and they open outside.
        const follow = (event: MouseEvent) => {
          const link = (event.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
          if (!link) return;
          event.preventDefault();
          onLink(link.href);
        };
        doc.addEventListener("click", follow);
        doc.addEventListener("auxclick", follow);
        // The window does not see what happens in here.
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

function Attachments({ account, m }: { account: string; m: Message }) {
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (m.attachments.length === 0) return null;
  const save = (index: number) => {
    setBusy(true);
    setStatus(null);
    api
      .saveAttachment(account, m.id, index)
      .then((name) => setStatus(t("Guardado en Descargas: {name}", { name })))
      .catch((e) => setStatus(String(e)))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <ul className="mt-3.5 flex flex-wrap gap-2">
        {m.attachments.map((a, i) => (
          <li key={i} className="flex w-[340px] max-w-full items-center gap-3 rounded-xl border border-input py-2 pl-3 pr-2">
            <File size={18} strokeWidth={1.7} className="shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px]" title={a.name || t("(sin nombre)")}>{a.name || t("(sin nombre)")}</span>
              <span className="block truncate text-xs text-subtle-foreground">{a.kind} · {size(a.size)}</span>
            </span>
            <button className={`${btn.secondary} h-7`} disabled={busy} onClick={() => save(i)}>{t("Guardar")}</button>
          </li>
        ))}
      </ul>
      {status && <p role="status" className="mt-2 text-xs text-muted-foreground">{status}</p>}
    </>
  );
}

function Body({ account, initial, onLink }: { account: string; initial: Message; onLink: (url: string) => void }) {
  const [m, setM] = useState(initial);
  const [images, setImages] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const showImages = () =>
    api
      .messageBody(account, initial.id, true)
      .then((full) => {
        setM(full);
        setImages(true);
      })
      .catch((e) => setImageError(String(e)));
  const missing = initial.html === null && initial.text === null;
  const [state, setState] = useState<"loading" | "done" | string>(missing ? "loading" : "done");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!missing) return;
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
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-input py-2 pl-3.5 pr-2 text-[13px] text-muted-foreground">
          {t("Imágenes remotas bloqueadas: al cargarlas, el remitente puede saber que has abierto el correo.")}
          <button className={`${btn.secondary} h-7 shrink-0 text-foreground`} onClick={showImages}>{t("Cargar imágenes")}</button>
        </div>
      )}
      {imageError && <p role="alert">{imageError}</p>}
      {m.html ? <HtmlBody html={m.html} images={images} ownColors={m.ownColors} onLink={onLink} /> : <pre className="whitespace-pre-wrap font-sans leading-normal [overflow-wrap:anywhere]">{m.text}</pre>}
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
  /** After an action on the ticked ones: reload, and drop from the selection the keys (`account/id`) it reached. */
  onBatch: (done: string[]) => void;
  onClearMarks: () => void;
}

export function Toolbar({ open, marked, acting, onChanged, onBatch, onClearMarks }: ToolbarProps) {
  const [targets, setTargets] = useState<Mailbox[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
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
    setBusy(true);
    setMessage(null);
    const done: string[] = [];
    try {
      let synced = true;
      for (const t of on) {
        synced = (await api.act(t.account, t.id, action, t.place)) && synced;
        done.push(`${t.account}/${t.id}`);
      }
      if (!synced) setMessage(t("Hecho en Gmail. Se verá aquí tras sincronizar."));
      if (batch) onBatch(done);
      else onChanged(synced ? next(open!) : open);
    } catch (e) {
      setMessage(batch ? t("{error} (hecho en {done} de {all}; el resto sigue marcado)", { error: String(e), done: done.length, all: on.length }) : String(e));
      // It may have been applied to some of them.
      if (batch) onBatch(done);
      else onChanged(open);
    } finally {
      setBusy(false);
    }
  };
  const off = busy || acting || on.length === 0;
  const place = on[0]?.place ?? null;
  const back = place ? restore[place] : filing(on) === "restore" ? restore.archive : null;
  const allRead = on.every((t) => !t.unread);
  const allStarred = on.length > 0 && on.every((t) => t.starred);
  const icon = { size: 16, strokeWidth: 1.6, "aria-hidden": true } as const;
  const close = () => null;
  return (
    <div data-tauri-drag-region className="relative flex h-full min-w-0 flex-1">
    {/* Scrolls sideways when the window is too narrow for every action, instead of overlapping. */}
    <div data-tauri-drag-region className={`flex h-full min-w-0 flex-1 items-center gap-2 overflow-x-auto [scrollbar-width:none] [&>*]:shrink-0 ${batch ? "px-2" : "justify-center"}`} role="toolbar" aria-label={t("Acciones de la conversación")}>
      {batch && (
        // In the flow, not over the buttons; the word goes first when the window is narrow. It grows
        // as much as the gap at the end, which keeps the buttons centred while there is room.
        <span className="flex min-w-max flex-1 basis-0">
        <span className="mr-1.5 flex h-7 shrink-0 items-center gap-0.5 rounded-full bg-accent pl-2.5 pr-0.5 text-[13px] font-semibold tabular-nums">
          <span role="status" aria-label={`${marked.length} ${t(marked.length === 1 ? "seleccionado" : "seleccionados")}`}>
            {marked.length}
            <span className="@max-[760px]:hidden"> {t(marked.length === 1 ? "seleccionado" : "seleccionados")}</span>
          </span>
          <IconButton label={t("Borrar selección (Esc)")} className={`${btn.icon} size-6!`} onClick={onClearMarks}><X size={14} aria-hidden /></IconButton>
        </span>
        </span>
      )}
      <div className={btn.group}>
      {back ? (
        <IconButton label={t(back.label)} disabled={off} onClick={() => run({ kind: "restore" }, close)}><back.Icon {...icon} /></IconButton>
      ) : (
        <IconButton label={t("Archivar")} disabled={off || filing(on) === null} onClick={() => run({ kind: "archive" }, close)}><Archive {...icon} /></IconButton>
      )}
      {place !== "spam" && <IconButton label={t("Marcar como spam")} disabled={off} onClick={() => run({ kind: "spam" }, close)}><OctagonAlert {...icon} /></IconButton>}
      {place !== "trash" && <IconButton label={t("Mover a la papelera")} disabled={off} onClick={() => run({ kind: "trash" }, close)}><Trash2 {...icon} /></IconButton>}
      </div>
      <div className={btn.group}>
      {allStarred ? (
        <IconButton label={t("Quitar estrella")} disabled={off} onClick={() => run({ kind: "unstar" }, (o) => ({ ...o, starred: false }))}><StarOff {...icon} /></IconButton>
      ) : (
        <IconButton label={t("Destacar")} disabled={off} onClick={() => run({ kind: "star" }, (o) => ({ ...o, starred: true }))}><Star {...icon} /></IconButton>
      )}
      {allRead ? (
        <IconButton label={t("Marcar como no leído")} disabled={off} onClick={() => run({ kind: "unread" }, close)}><Mail {...icon} /></IconButton>
      ) : (
        <IconButton label={t("Marcar como leído")} disabled={off} onClick={() => run({ kind: "read" }, (o) => ({ ...o, unread: false }))}><MailOpen {...icon} /></IconButton>
      )}
      </div>
      <div className={btn.group}>
      <Menu
        label={t("Mover a")}
        icon={<FolderInput {...icon} />}
        disabled={off || targets.length === 0}
        heading
        groups={[targets.map((x) => ({ label: viewName(x), select: () => run({ kind: "move", mailbox: x.id }, close) }))]}
      />
      <LabelMenu
        account={account}
        ids={on.map((t) => t.id)}
        place={place}
        disabled={off}
        onPick={(mailbox, add) => run({ kind: "label", mailbox, on: add }, (o) => o)}
      />
      </div>
      {batch && <span data-tauri-drag-region className="flex-1 basis-0" aria-hidden />}
    </div>
      {message && (
        <span role="status" className="absolute left-1/2 top-[58px] z-10 max-w-md -translate-x-1/2 rounded-xl border border-input bg-popover px-3 py-1.5 text-xs text-muted-foreground shadow-md">
          {message}
        </span>
      )}
    </div>
  );
}

function LinkDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <Confirm
      title={t("¿Abrir este enlace en el navegador?")}
      action={t("Abrir")}
      onConfirm={() => api.openLink(url).then(onClose, (e) => setError(String(e)))}
      onClose={onClose}
    >
      <code className="block max-h-40 overflow-y-auto rounded-lg bg-muted p-2 text-foreground [overflow-wrap:anywhere]">{url}</code>
      {error && <p role="alert" className="mt-2">{error}</p>}
    </Confirm>
  );
}

interface Props {
  open: Open | null;
  /** The mailboxes of every account, for the names of the labels. */
  boxes: View[];
  /** Changes after every action: the labels may be others. */
  stamp: number;
  acting: boolean;
  /** An action on the whole open conversation. */
  onAct: (action: Action) => void;
  onCompose: (start: Start) => void;
}

const empty = "grid flex-1 place-items-center font-display text-[22px] font-light text-muted-foreground";
const sender = (from: string) => from.replace(/\s*<[^<>]*>$/, "") || from;

interface MessageProps {
  account: string;
  m: Message;
  /** What its menu offers for the whole conversation. */
  actions: (MenuItem | false)[][];
  acting: boolean;
  onCompose: (start: Start) => void;
  onLink: (url: string) => void;
}

function MessageView({ account, m, actions, acting, onCompose, onLink }: MessageProps) {
  const [details, setDetails] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const edit = () => {
    setOpening(true);
    setError(null);
    resume(account, m).then(onCompose, (e) => setError(String(e))).finally(() => setOpening(false));
  };
  const reply = { label: t("Responder"), Icon: Reply, select: () => void replyTo(account, m).then(onCompose) };
  const replyAll = m.replyAll !== null && { label: t("Responder a todos"), Icon: ReplyAll, select: () => void replyAllTo(account, m).then(onCompose) };
  const forward = { label: t("Reenviar"), Icon: Forward, select: () => onCompose(forwardOf(account, m)) };
  const attached = { label: t("Reenviar como adjunto"), Icon: Paperclip, select: () => onCompose(forwardAttachedOf(account, m)) };
  return (
    <>
      <header className="mb-4 flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-[180px] flex-1 text-[13px]">
          <button className="flex max-w-full items-center gap-1 text-left font-semibold" aria-expanded={details} onClick={() => setDetails((d) => !d)}>
            <ChevronRight size={14} aria-hidden className={`shrink-0 text-subtle-foreground transition-transform duration-200 motion-reduce:transition-none ${details ? "rotate-90" : ""}`} />
            <span className={details ? "[overflow-wrap:anywhere]" : "truncate"}>{details ? m.from : sender(m.from)}</span>
          </button>
          {m.to.length > 0 && (
            <div className={`pl-[18px] text-subtle-foreground [overflow-wrap:anywhere] ${details ? "" : "truncate"}`}>{t("Para: {people}", { people: m.to.join(", ") })}</div>
          )}
        </div>
        {/* Goes under the sender when there is no room for both. */}
        <div className="flex gap-3">
        <time className="text-[13px] leading-[30px] tabular-nums text-subtle-foreground">{longDate(m.date)}</time>
        {m.draft ? (
          <button className={`${btn.secondary} shrink-0`} disabled={opening} onClick={edit}><PenLine size={15} aria-hidden />{t("Seguir escribiendo")}</button>
        ) : (
        <div className="flex h-[30px] shrink-0 overflow-hidden rounded-full bg-muted">
          <button className="flex items-center gap-2 pl-3.5 pr-2.5 text-[13px] font-medium hover:bg-accent" onClick={reply.select}>
            <Reply size={15} aria-hidden />{t("Responder")}
          </button>
          <Menu
            label={t("Más formas de responder")}
            align="end"
            className="grid w-7 place-items-center border-l border-input hover:bg-accent"
            icon={<ChevronDown size={14} aria-hidden />}
            groups={[[replyAll, forward, attached]]}
          />
        </div>
        )}
        <Menu
          label={t("Más acciones")}
          align="end"
          className={`${btn.icon} mt-px size-7! shrink-0`}
          disabled={acting}
          icon={<Ellipsis size={16} aria-hidden />}
          groups={[m.draft ? [] : [reply, replyAll, forward, attached], ...actions]}
        />
        </div>
      </header>
      {error && <p role="alert" className="pb-3 text-[13px]">{error}</p>}
      <Body account={account} initial={m} onLink={onLink} />
    </>
  );
}

export function Reader({ open, boxes, stamp, acting, onAct, onCompose }: Props) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  // Older read messages start folded; the latest and the unread ones start open.
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  // The folded row that was just opened: its button is gone, so focus moves to the open message.
  const [unfolded, setUnfolded] = useState<string | null>(null);
  useEffect(() => {
    if (unfolded) document.querySelector<HTMLElement>(`[id="msg-${unfolded}"] button`)?.focus();
  }, [unfolded]);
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

  if (!open) return <p className={empty}>{t("Ninguna conversación abierta")}</p>;
  if (error) return <p role="alert" className="px-6 py-4 text-[13px]">{error}</p>;
  if (!messages) return <p className={empty}>{t("Cargando…")}</p>;

  const last = messages[messages.length - 1];
  const labels = boxes.filter((b) => messages.some((m) => m.mailboxes.includes(b.id)));
  const actions: (MenuItem | false)[][] = [
    [
      !open.place &&
        (open.pinned
          ? { label: t("Desfijar"), Icon: PinOff, select: () => onAct({ kind: "unpin" }) }
          : { label: t("Fijar arriba"), Icon: Pin, select: () => onAct({ kind: "pin" }) }),
      !open.place &&
        (open.muted
          ? { label: t("Dejar de silenciar"), Icon: Bell, select: () => onAct({ kind: "unmute" }) }
          : { label: t("Silenciar"), Icon: BellOff, select: () => onAct({ kind: "mute" }) }),
    ],
    [open.place !== "trash" && { label: t("Mover a la papelera"), Icon: Trash2, select: () => onAct({ kind: "trash" }) }],
  ];
  return (
    <article key={`${open.account}/${open.id}`} className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-6 pt-1.5 group-data-[pane=hidden]/mail:px-[max(6px,calc((100%-880px)/2))]">
      <header className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-b border-border px-10 pb-[18px] pt-[26px] group-data-[pane=bottom]/mail:pt-3.5">
        <h2 className="text-balance font-display text-[30px] font-[560] leading-[1.12] [overflow-wrap:anywhere] group-data-[pane=bottom]/mail:text-2xl">{last?.subject || t("(sin asunto)")}</h2>
        {labels.length > 0 && (
          <ul className="flex min-w-0 flex-wrap gap-1.5" aria-label={t("Etiquetas")}>
            {labels.map((b) => (
              <li key={b.id} title={viewName(b)} className="max-w-60 truncate rounded-full bg-muted px-3 text-[11.5px] leading-6 text-muted-foreground">{viewName(b)}</li>
            ))}
          </ul>
        )}
      </header>
      {messages.map((m) =>
        folded.has(m.id) ? (
          <button
            key={m.id}
            className="flex w-full items-baseline gap-3 border-b border-border px-10 py-3 text-left text-[13px] text-subtle-foreground hover:bg-accent/50"
            aria-expanded={false}
            aria-controls={`msg-${m.id}`}
            onClick={() => {
              setFolded((f) => new Set([...f].filter((x) => x !== m.id)));
              setUnfolded(m.id);
            }}
          >
            <span className="max-w-[200px] shrink-0 truncate font-semibold">{sender(m.from)}</span>
            <span className="min-w-0 flex-1 truncate">{m.snippet}</span>
            <time className="shrink-0 tabular-nums">{longDate(m.date)}</time>
          </button>
        ) : (
          <section key={m.id} id={`msg-${m.id}`} className="border-b border-border px-10 py-3.5">
            <MessageView account={open.account} m={m} actions={actions} acting={acting} onCompose={onCompose} onLink={(url) => { const start = mailto(url, open.account); if (start) onCompose(start); else setLink(url); }} />
          </section>
        ),
      )}
      {last && !last.draft && (
        <button
          className="mx-10 mt-4 flex w-[calc(100%-80px)] items-center gap-2 border-t border-dashed border-border pt-4 text-left text-[13px] text-subtle-foreground hover:text-foreground"
          onClick={() => void replyTo(open.account, last).then(onCompose)}
        >
          <Reply size={15} aria-hidden />{t("Escribe una respuesta…")}
        </button>
      )}
      {link && <LinkDialog url={link} onClose={() => setLink(null)} />}
    </article>
  );
}
