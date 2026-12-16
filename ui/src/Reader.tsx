import { useEffect, useRef, useState } from "react";
import { type Action, type Mailbox, type Message, api } from "./api";
import { longDate, size } from "./format";
import { type Start, forwardOf, replyTo } from "./Composer";
import type { Open } from "./ThreadList";

// No scripts, no network, no navigation: only what `sanitize_html` left. `allow-same-origin` (without
// scripts) lets us read the height to fit the frame; it cannot run anything.
// NEVER add `allow-scripts` next to `allow-same-origin`: the frame would then have the app's origin.
const frameHead = (images: boolean) =>
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'${images ? "; img-src https:" : ""}">` +
  `<style>body{margin:0;font:14px/1.5 system-ui,sans-serif;color:#ececec;overflow-wrap:anywhere}html{background:#131314}` +
  `a{color:#82a7cc}table,img{max-width:100%}img{height:auto}</style>`;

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
      <ul className="attachments">
        {m.attachments.map((a, i) => (
          <li key={i}>
            {a.name} <span>{a.kind} · {size(a.size)}</span>{" "}
            <button className="tool" disabled={busy} onClick={() => save(i)}>Guardar</button>
          </li>
        ))}
      </ul>
      {status && <p role="status" className="notice">{status}</p>}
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
        <p className="snippet">{m.snippet}</p>
        {state === "loading" ? (
          <p className="hint small">Descargando el mensaje…</p>
        ) : (
          <p role="alert">
            {state} <button className="more" onClick={() => setAttempt((n) => n + 1)}>Reintentar</button>
          </p>
        )}
      </>
    );
  return (
    <>
      {m.blockedImages && (
        <p className="blocked">
          Las imágenes están bloqueadas: al cargarlas, el remitente puede saber que has abierto el correo.
          <button className="tool" onClick={showImages}>Mostrar imágenes</button>
        </p>
      )}
      {imageError && <p role="alert">{imageError}</p>}
      {m.html ? <HtmlBody html={m.html} images={images} onLink={onLink} /> : <pre className="text">{m.text}</pre>}
      <Attachments account={account} m={m} />
    </>
  );
}

function Toolbar({ open, onChanged }: { open: Open; onChanged: (next: Open | null) => void }) {
  const [targets, setTargets] = useState<Mailbox[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    api.moveTargets(open.account).then(setTargets).catch((e) => setMessage(String(e)));
  }, [open.account]);

  const run = (action: Action, next: Open | null) => {
    setBusy(true);
    setMessage(null);
    api
      .act(open.account, open.id, action)
      .then((synced) => {
        if (!synced) setMessage("Hecho en Gmail. Se verá aquí tras sincronizar.");
        onChanged(synced ? next : open);
      })
      .catch((e) => {
        setMessage(String(e));
        // It may have been applied to some of the messages.
        onChanged(open);
      })
      .finally(() => setBusy(false));
  };
  const tool = (label: string, action: Action, next: Open | null) => (
    <button className="tool" disabled={busy} onClick={() => run(action, next)}>{label}</button>
  );
  return (
    <div className="toolbar" role="toolbar" aria-label="Acciones de la conversación">
      {tool("Leído", { kind: "read" }, open)}
      {tool("No leído", { kind: "unread" }, null)}
      {open.starred
        ? tool("Quitar estrella", { kind: "unstar" }, { ...open, starred: false })
        : tool("Destacar", { kind: "star" }, { ...open, starred: true })}
      {open.pinned
        ? tool("Desfijar", { kind: "unpin" }, { ...open, pinned: false })
        : tool("Fijar", { kind: "pin" }, { ...open, pinned: true })}
      {tool("Archivar", { kind: "archive" }, null)}
      {tool("Papelera", { kind: "trash" }, null)}
      <select
        className="tool"
        aria-label="Mover a"
        disabled={busy || targets.length === 0}
        value=""
        onChange={(e) => run({ kind: "move", mailbox: e.target.value }, null)}
      >
        <option value="" disabled>Mover a…</option>
        {targets.map((t) => (
          <option key={t.id} value={t.id}>{t.name}</option>
        ))}
      </select>
      {message && <span role="status" className="notice">{message}</span>}
    </div>
  );
}

function LinkDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="link" onClose={onClose}>
      <p>¿Abrir este enlace en el navegador?</p>
      <code>{url}</code>
      {error && <p role="alert">{error}</p>}
      <div>
        <button className="tool" autoFocus onClick={onClose}>Cancelar</button>
        <button className="tool" onClick={() => api.openLink(url).then(onClose, (e) => setError(String(e)))}>Abrir</button>
      </div>
    </dialog>
  );
}

interface Props {
  open: Open | null;
  onChanged: (next: Open | null) => void;
  onCompose: (start: Start) => void;
}

export function Reader({ open, onChanged, onCompose }: Props) {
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

  if (!open) return <p className="hint">Ninguna conversación abierta</p>;
  if (error) return <p role="alert">{error}</p>;
  if (!messages) return <p className="hint small">Cargando…</p>;

  return (
    <article className="conversation">
      <Toolbar key={`${open.account}/${open.id}`} open={open} onChanged={onChanged} />
      <h2>{messages[messages.length - 1]?.subject}</h2>
      {messages.map((m) => (
        <section key={m.id} className="message">
          <header>
            <strong>{m.from}</strong>
            <time>{longDate(m.date)}</time>
            {m.to.length > 0 && <div className="to">Para: {m.to.join(", ")}</div>}
          </header>
          <Body account={open.account} initial={m} onLink={setLink} />
          <div className="actions">
            <button className="tool" onClick={() => onCompose(replyTo(open.account, m))}>Responder</button>
            <button className="tool" onClick={() => onCompose(forwardOf(open.account, m))}>Reenviar</button>
          </div>
        </section>
      ))}
      {link && <LinkDialog url={link} onClose={() => setLink(null)} />}
    </article>
  );
}
