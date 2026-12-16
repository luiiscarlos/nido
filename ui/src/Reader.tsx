import { useEffect, useRef, useState } from "react";
import { type Message, api } from "./api";
import { longDate, size } from "./format";

// No scripts, no network, no navigation: only what `sanitize_html` left. `allow-same-origin` (without
// scripts) lets us read the height to fit the frame; it cannot run anything.
// NEVER add `allow-scripts` next to `allow-same-origin`: the frame would then have the app's origin.
const FRAME_HEAD =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">` +
  `<style>body{margin:0;font:14px/1.5 system-ui,sans-serif;color:#ececec;overflow-wrap:anywhere}html{background:#131314}` +
  `table{max-width:100%}</style>`;

function HtmlBody({ html }: { html: string }) {
  const [height, setHeight] = useState(120);
  const observer = useRef<ResizeObserver | null>(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  return (
    <iframe
      title="Contenido del mensaje"
      sandbox="allow-same-origin"
      scrolling="no"
      referrerPolicy="no-referrer"
      srcDoc={FRAME_HEAD + html}
      style={{ height }}
      onLoad={(e) => {
        const doc = e.currentTarget.contentDocument;
        if (!doc) return;
        // Follows the content (fonts and tables settle after the load).
        observer.current?.disconnect();
        observer.current = new ResizeObserver(() => setHeight(doc.body.scrollHeight));
        observer.current.observe(doc.body);
        setHeight(doc.body.scrollHeight);
      }}
    />
  );
}

function Attachments({ m }: { m: Message }) {
  if (m.attachments.length === 0) return null;
  return (
    <ul className="attachments">
      {m.attachments.map((a, i) => (
        <li key={i}>
          {a.name} <span>{a.kind} · {size(a.size)}</span>
        </li>
      ))}
    </ul>
  );
}

function Body({ account, initial }: { account: string; initial: Message }) {
  const [m, setM] = useState(initial);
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
      {m.html ? <HtmlBody html={m.html} /> : <pre className="text">{m.text}</pre>}
      <Attachments m={m} />
    </>
  );
}

interface Props {
  open: { account: string; id: string } | null;
}

export function Reader({ open }: Props) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMessages(null);
    setError(null);
    if (!open) return;
    let active = true; // an answer for a conversation that is no longer open is dropped
    api
      .thread(open.account, open.id)
      .then((m) => active && setMessages(m))
      .catch((e) => active && setError(String(e)));
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return <p className="hint">Ninguna conversación abierta</p>;
  if (error) return <p role="alert">{error}</p>;
  if (!messages) return <p className="hint small">Cargando…</p>;

  return (
    <article className="conversation">
      <h2>{messages[messages.length - 1]?.subject}</h2>
      {messages.map((m) => (
        <section key={m.id} className="message">
          <header>
            <strong>{m.from}</strong>
            <time>{longDate(m.date)}</time>
            {m.to.length > 0 && <div className="to">Para: {m.to.join(", ")}</div>}
          </header>
          <Body account={open.account} initial={m} />
        </section>
      ))}
    </article>
  );
}
