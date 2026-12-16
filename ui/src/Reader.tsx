import { useEffect, useRef, useState } from "react";
import { type Action, type Mailbox, type Message, api } from "./api";
import { longDate, size } from "./format";
import { type Start, forwardOf, replyTo } from "./Composer";
import { Archive, File, FolderInput, Forward, Mail, MailOpen, Pin, PinOff, Reply, Star, StarOff, Trash2 } from "lucide-react";
import { Confirm, IconButton, Menu, btn } from "./components/ui";
import type { Open } from "./ThreadList";

// No scripts, no network, no navigation: only what `sanitize_html` left. `allow-same-origin` (without
// scripts) lets us read the height to fit the frame; it cannot run anything.
// NEVER add `allow-scripts` next to `allow-same-origin`: the frame would then have the app's origin.
const frameHead = (images: boolean) =>
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'${images ? "; img-src https:" : ""}">` +
  `<style>body{margin:0;font:14px/1.5 system-ui,sans-serif;color:#1f1f1f;padding:16px;overflow-wrap:anywhere}html{background:#fff}` +
  `a{color:#2a5db0}table,img{max-width:100%}img{height:auto}</style>`;

function HtmlBody({ html, images, onLink }: { html: string; images: boolean; onLink: (url: string) => void }) {
  const [height, setHeight] = useState(120);
  const observer = useRef<ResizeObserver | null>(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  return (
    <iframe
      title="Contenido del mensaje"
      sandbox="allow-same-origin"
      scrolling="no"
      referrerPolicy="no-referrer"
      srcDoc={frameHead(images) + html}
      className="block w-full bg-white"
      style={{ height }}
      onLoad={(e) => {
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
        // Follows the content (fonts and tables settle after the load).
        observer.current?.disconnect();
        observer.current = new ResizeObserver(() => setHeight(doc.body.scrollHeight));
        observer.current.observe(doc.body);
        setHeight(doc.body.scrollHeight);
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
      .then((name) => setStatus(`Guardado en Descargas: ${name}`))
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
              <span className="block truncate text-[13px]" title={a.name}>{a.name}</span>
              <span className="block truncate text-xs text-subtle-foreground">{a.kind} · {size(a.size)}</span>
            </span>
            <button className={`${btn.secondary} h-7`} disabled={busy} onClick={() => save(i)}>Guardar</button>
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
          <p className="my-2 text-[13px] text-muted-foreground">Descargando el mensaje…</p>
        ) : (
          <p role="alert">
            {state} <button className={btn.secondary} onClick={() => setAttempt((n) => n + 1)}>Reintentar</button>
          </p>
        )}
      </>
    );
  return (
    <>
      {m.blockedImages && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-input py-2 pl-3.5 pr-2 text-[13px] text-muted-foreground">
          Imágenes remotas bloqueadas: al cargarlas, el remitente puede saber que has abierto el correo.
          <button className={`${btn.secondary} h-7 shrink-0 text-foreground`} onClick={showImages}>Cargar imágenes</button>
        </div>
      )}
      {imageError && <p role="alert">{imageError}</p>}
      {m.html ? <HtmlBody html={m.html} images={images} onLink={onLink} /> : <pre className="whitespace-pre-wrap bg-white p-4 font-sans text-[#1f1f1f] [overflow-wrap:anywhere]">{m.text}</pre>}
      <Attachments account={account} m={m} />
    </>
  );
}

export function Toolbar({ open, onChanged }: { open: Open | null; onChanged: (next: Open | null) => void }) {
  const [targets, setTargets] = useState<Mailbox[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const account = open?.account;
  useEffect(() => {
    if (account) api.moveTargets(account).then(setTargets).catch((e) => setMessage(String(e)));
  }, [account]);

  const run = (action: Action, next: (o: Open) => Open | null) => {
    if (!open) return;
    setBusy(true);
    setMessage(null);
    api
      .act(open.account, open.id, action)
      .then((synced) => {
        if (!synced) setMessage("Hecho en Gmail. Se verá aquí tras sincronizar.");
        onChanged(synced ? next(open) : open);
      })
      .catch((e) => {
        setMessage(String(e));
        // It may have been applied to some of the messages.
        onChanged(open);
      })
      .finally(() => setBusy(false));
  };
  const off = busy || !open;
  const icon = { size: 16, strokeWidth: 1.7, "aria-hidden": true } as const;
  const close = () => null;
  const keep = (o: Open) => o;
  const divider = <span className="mx-0.5 h-6 w-px bg-border" aria-hidden />;
  return (
    <div data-tauri-drag-region className="flex h-full min-w-0 flex-1 items-center justify-center gap-0.5" role="toolbar" aria-label="Acciones de la conversación">
      <IconButton label="Archivar" disabled={off} onClick={() => run({ kind: "archive" }, close)}><Archive {...icon} /></IconButton>
      <IconButton label="Mover a la papelera" disabled={off} onClick={() => run({ kind: "trash" }, close)}><Trash2 {...icon} /></IconButton>
      {divider}
      {open?.starred ? (
        <IconButton label="Quitar estrella" disabled={off} onClick={() => run({ kind: "unstar" }, (o) => ({ ...o, starred: false }))}><StarOff {...icon} /></IconButton>
      ) : (
        <IconButton label="Destacar" disabled={off} onClick={() => run({ kind: "star" }, (o) => ({ ...o, starred: true }))}><Star {...icon} /></IconButton>
      )}
      <IconButton label="Marcar como leído" disabled={off} onClick={() => run({ kind: "read" }, keep)}><MailOpen {...icon} /></IconButton>
      <IconButton label="Marcar como no leído" disabled={off} onClick={() => run({ kind: "unread" }, close)}><Mail {...icon} /></IconButton>
      {divider}
      <Menu
        label="Mover a"
        icon={<FolderInput {...icon} />}
        disabled={off || targets.length === 0}
        items={targets.map((t) => ({ id: t.id, name: t.name, select: () => run({ kind: "move", mailbox: t.id }, close) }))}
      />
      {open?.pinned ? (
        <IconButton label="Desfijar" disabled={off} onClick={() => run({ kind: "unpin" }, (o) => ({ ...o, pinned: false }))}><PinOff {...icon} /></IconButton>
      ) : (
        <IconButton label="Fijar" disabled={off} onClick={() => run({ kind: "pin" }, (o) => ({ ...o, pinned: true }))}><Pin {...icon} /></IconButton>
      )}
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
      title="¿Abrir este enlace en el navegador?"
      action="Abrir"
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
  onCompose: (start: Start) => void;
}

const empty = "grid flex-1 place-items-center font-display text-[22px] font-light text-muted-foreground";

export function Reader({ open, onCompose }: Props) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const account = open?.account;
  const id = open?.id;
  const latest = open?.message;

  useEffect(() => {
    setMessages(null);
    setError(null);
    if (!account || !id || !latest) return;
    let active = true; // an answer for a conversation that is no longer open is dropped
    api
      .thread(account, id)
      // A search result from the server may not be in the local copy.
      .then((m) => (m.length > 0 ? m : api.messageBody(account, latest).then((one) => [one])))
      .then((m) => active && setMessages(m))
      .catch((e) => active && setError(String(e)));
    return () => {
      active = false;
    };
  }, [account, id, latest]);

  if (!open) return <p className={empty}>Ninguna conversación abierta</p>;
  if (error) return <p role="alert" className="px-6 py-4 text-[13px]">{error}</p>;
  if (!messages) return <p className={empty}>Cargando…</p>;

  return (
    <article key={`${open.account}/${open.id}`} className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-6 pt-1.5">
      <header className="border-b border-border px-10 pb-[18px] pt-[26px]">
        <h2 className="text-balance font-display text-[30px] font-[560] leading-[1.12] [overflow-wrap:anywhere]">{messages[messages.length - 1]?.subject}</h2>
      </header>
      {messages.map((m) => (
        <section key={m.id} className="border-b border-border px-10 py-3.5 last:border-b-0">
          <header className="mb-4 flex items-start gap-3">
            <div className="min-w-0 flex-1 text-[13px]">
              <div className="font-semibold [overflow-wrap:anywhere]">{m.from}</div>
              {m.to.length > 0 && <div className="text-subtle-foreground [overflow-wrap:anywhere]">Para: {m.to.join(", ")}</div>}
            </div>
            <time className="text-[13px] leading-[30px] tabular-nums text-subtle-foreground">{longDate(m.date)}</time>
            <div className="flex h-[30px] shrink-0 overflow-hidden rounded-full bg-muted">
              <button className="flex items-center gap-2 pl-3.5 pr-2.5 text-[13px] font-medium hover:bg-accent" onClick={() => onCompose(replyTo(open.account, m))}>
                <Reply size={15} aria-hidden />Responder
              </button>
              <button className="grid w-8 place-items-center border-l border-input hover:bg-accent" aria-label="Reenviar" title="Reenviar" onClick={() => onCompose(forwardOf(open.account, m))}>
                <Forward size={15} aria-hidden />
              </button>
            </div>
          </header>
          <Body account={open.account} initial={m} onLink={setLink} />
        </section>
      ))}
      {link && <LinkDialog url={link} onClose={() => setLink(null)} />}
    </article>
  );
}
