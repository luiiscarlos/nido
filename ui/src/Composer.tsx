import { useState } from "react";
import { type Draft, type Message, api } from "./api";
import { Paperclip, X } from "lucide-react";
import { btn } from "./components/ui";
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

const field = "flex min-h-[42px] items-center gap-3 border-b border-border text-[13px] focus-within:border-ring";
const name = "w-[52px] shrink-0 text-subtle-foreground";
const input = "min-w-0 flex-1 bg-transparent outline-none! placeholder:text-subtle-foreground";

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
    <form className="flex min-h-0 flex-1 flex-col overflow-y-auto px-[46px] pb-6 pt-8" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <h2 className="mb-[18px] font-display text-[30px] font-[560] leading-[1.12]">{title}</h2>
      <fieldset disabled={sending} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {start.mode.kind === "new" && accounts.length > 1 && (
          <label className={field}>
            <span className={name}>De</span>
            <select className={`${input} [&>option]:bg-popover`} value={account} onChange={(e) => setAccount(e.target.value)}>
              {accounts.map((a) => <option key={a}>{a}</option>)}
            </select>
          </label>
        )}
        <label className={field}><span className={name}>Para</span><input className={input} value={to} onChange={(e) => setTo(e.target.value)} required autoFocus={!to} /></label>
        <label className={field}><span className={name}>Cc</span><input className={input} value={cc} onChange={(e) => setCc(e.target.value)} /></label>
        <label className={field}><span className={name}>Cco</span><input className={input} value={bcc} onChange={(e) => setBcc(e.target.value)} /></label>
        <label className={field}><span className={name}>Asunto</span><input className={input} value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
        <textarea className="min-h-40 flex-1 resize-none py-[18px] leading-[1.7] placeholder:text-subtle-foreground" aria-label="Mensaje" placeholder="Escribe el mensaje" value={text} onChange={(e) => setText(e.target.value)} autoFocus={!!to} />
        {start.mode.kind === "reply" && <p className="pb-3 text-xs text-muted-foreground">Si el mensaje original tiene texto plano, se cita al enviar.</p>}
        {start.mode.kind === "forward" && <p className="pb-3 text-xs text-muted-foreground">El mensaje original y sus adjuntos se incluyen al enviar.</p>}
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2 pb-3">
            {files.map((f, i) => (
              <li key={i} className="flex max-w-full items-center gap-2 rounded-xl border border-input py-1 pl-3 pr-1 text-[13px]">
                <span className="min-w-0 truncate">{f.name}</span>
                <span className="shrink-0 text-xs text-subtle-foreground">{size(f.size)}</span>
                <button type="button" className={`${btn.icon} size-7`} aria-label={`Quitar ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={14} aria-hidden /></button>
              </li>
            ))}
          </ul>
        )}
        {error && <p role="alert" className="pb-3 text-[13px]">{error}</p>}
        <div className="flex items-center gap-2 border-t border-border pt-3">
          <button className={btn.primary} type="submit">{sending ? "Enviando…" : "Enviar"}</button>
          <label className={`${btn.ghost} cursor-pointer text-muted-foreground focus-within:outline-2 focus-within:outline-ring`}>
            <Paperclip size={16} strokeWidth={1.7} aria-hidden />
            Adjuntar
            <input
              type="file"
              multiple
              className="sr-only"
              onChange={(e) => {
                setFiles([...files, ...Array.from(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
          </label>
          <button className={`${btn.ghost} ml-auto text-muted-foreground`} type="button" onClick={dirty && !discarding ? () => setDiscarding(true) : onClose}>
            {discarding ? "Se perderá lo escrito. Descartar" : "Descartar"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
