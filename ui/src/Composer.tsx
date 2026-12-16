import { useState } from "react";
import { type Draft, type Message, api } from "./api";
import { size } from "./format";

// Gmail takes 25 MB and attachments grow by a third when encoded. Rust checks it again.
const MAX_FILES = 18 * 1024 * 1024;

/** What a new form starts with. */
export type Start = Pick<Draft, "account" | "mode" | "to" | "subject">;

const prefixed = (prefix: string, subject: string) =>
  subject.toLowerCase().startsWith(prefix.toLowerCase()) ? subject : `${prefix} ${subject}`;

export const replyTo = (account: string, m: Message): Start => ({
  account,
  mode: { kind: "reply", id: m.id },
  to: m.from.match(/<([^<>]+)>$/)?.[1] ?? m.from,
  subject: prefixed("Re:", m.subject),
});

export const forwardOf = (account: string, m: Message): Start => ({
  account,
  mode: { kind: "forward", id: m.id },
  to: "",
  subject: prefixed("Fwd:", m.subject),
});

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(new Error(`No se pudo leer ${file.name}`));
    reader.readAsDataURL(file);
  });

interface Props {
  start: Start;
  accounts: string[];
  onClose: () => void;
}

export function Composer({ start, accounts, onClose }: Props) {
  const [account, setAccount] = useState(start.account);
  const [to, setTo] = useState(start.to);
  const [cc, setCc] = useState("");
  const [bcc, setBcc] = useState("");
  const [subject, setSubject] = useState(start.subject);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);

  const send = async () => {
    setError(null);
    if (files.reduce((n, f) => n + f.size, 0) > MAX_FILES) {
      setError("Los adjuntos pasan de 18 MB.");
      return;
    }
    setSending(true);
    try {
      const encoded = await Promise.all(
        files.map(async (f) => ({
          name: f.name,
          contentType: f.type || "application/octet-stream",
          data: await base64(f),
        })),
      );
      await api.send({ account, mode: start.mode, to, cc, bcc, subject, text, files: encoded });
      onClose();
    } catch (e) {
      setError(String(e));
      setSending(false);
    }
  };
  const dirty = text.trim() !== "" || files.length > 0;
  const title = { new: "Mensaje nuevo", reply: "Responder", forward: "Reenviar" }[start.mode.kind];

  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <h2>{title}</h2>
      <fieldset disabled={sending}>
        {start.mode.kind === "new" && accounts.length > 1 && (
          <label>
            De
            <select value={account} onChange={(e) => setAccount(e.target.value)}>
              {accounts.map((a) => <option key={a}>{a}</option>)}
            </select>
          </label>
        )}
        <label>Para<input value={to} onChange={(e) => setTo(e.target.value)} required autoFocus={!to} /></label>
        <label>Cc<input value={cc} onChange={(e) => setCc(e.target.value)} /></label>
        <label>Cco<input value={bcc} onChange={(e) => setBcc(e.target.value)} /></label>
        <label>Asunto<input value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
        <textarea aria-label="Mensaje" value={text} onChange={(e) => setText(e.target.value)} autoFocus={!!to} />
        {start.mode.kind === "reply" && <p className="notice">Si el mensaje original tiene texto plano, se cita al enviar.</p>}
        {start.mode.kind === "forward" && <p className="notice">El mensaje original y sus adjuntos se incluyen al enviar.</p>}
        {files.length > 0 && (
          <ul className="attachments">
            {files.map((f, i) => (
              <li key={i}>
                {f.name} <span>{size(f.size)}</span>{" "}
                <button type="button" aria-label={`Quitar ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>×</button>
              </li>
            ))}
          </ul>
        )}
        <div className="actions">
          <button className="tool" type="submit">{sending ? "Enviando…" : "Enviar"}</button>
          <label className="tool file">
            Adjuntar
            <input
              type="file"
              multiple
              onChange={(e) => {
                setFiles([...files, ...Array.from(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </label>
          <button className="tool" type="button" onClick={dirty && !discarding ? () => setDiscarding(true) : onClose}>
            {discarding ? "Se perderá lo escrito. Descartar" : "Descartar"}
          </button>
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
