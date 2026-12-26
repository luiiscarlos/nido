import { t } from "./i18n";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { held, keepBeforeGoing, stays } from "./closing";
import { type Contact, type Draft, type Message, type OpenDraft, type Signature, api } from "./api";
import { Tooltip } from "radix-ui";
import { ChevronDown, Paperclip, Plus, SendHorizontal, Signature as SignatureIcon, SpellCheck, X } from "lucide-react";
import { IconButton, Menu, Tip, btn } from "./components/ui";
import { size } from "./format";
import { MessageField } from "./MessageField";
import { Reveal } from "./components/Reveal";
import { textOf } from "./editable";

// Gmail takes 25 MB and attachments grow by a third when encoded. Rust checks it again.
const MAX_FILES = 18 * 1024 * 1024;
/** Without typing, before the draft is saved. */
const SAVE_AFTER = 3000;
/** Where the signature is in what the form says (`fields`). */
const SIGNATURE = 9;
/** Without anyone in it, a row of Cc, Bcc or Reply to closes after this long, in ms. */
const IDLE = 10000;

/** What a new form starts with. */
export type Start = Pick<Draft, "account" | "mode" | "to" | "subject"> &
  Partial<Pick<Draft, "cc" | "bcc" | "replyTo" | "text" | "html">> & { files?: File[]; saved?: string; formatted?: boolean; /** Its message in the outbox. */ queued?: number; /** The conversation it answers (`account/id`): it is written under it. */ under?: string };

const prefixed = (prefix: string, subject: string) =>
  subject.toLowerCase().startsWith(prefix.toLowerCase()) ? subject : `${prefix} ${subject}`.trim();

/** Who to answer: known or, for a message kept before nido noted it, what the server says. With no
 * answer soon the reply opens all the same, to the sender. */
const recipients = async (account: string, m: Message) => {
  if (m.replyKnown) return m;
  const late = new Promise<null>((done) => setTimeout(done, 5000, null));
  return { ...m, ...(await Promise.race([api.replyRecipients(account, m.id).catch(() => null), late])) };
};

const replyWith = (account: string, m: Message): Start => ({
  account,
  mode: { kind: "reply", id: m.id },
  to: m.replyTo,
  subject: prefixed("Re:", m.subject),
});

export const replyTo = async (account: string, m: Message) => replyWith(account, await recipients(account, m));

/** A plain reply if there is no one else. */
export const replyAllTo = async (account: string, m: Message): Promise<Start> => {
  const known = await recipients(account, m);
  return { ...replyWith(account, known), ...known.replyAll };
};

export const forwardOf = (account: string, m: Message): Start => ({
  account,
  mode: { kind: "forward", id: m.id },
  to: "",
  subject: prefixed("Fwd:", m.subject),
});

/** The original goes whole, as a file. */
export const forwardAttachedOf = (account: string, m: Message): Start => ({ ...forwardOf(account, m), mode: { kind: "forwardAttached", id: m.id } });

/** A draft kept in Gmail, to go on writing it. */
export const reopen = async (account: string, id: string) => startOf(await api.openDraft(account, id));
export const resume = (account: string, m: Message) => reopen(account, m.id);

/** A message of the outbox, to write it again. */
export const rewrite = async (id: number): Promise<Start> => ({ ...startOf(await api.editQueued(id)), queued: id });

const startOf = ({ id, formatted, draft }: OpenDraft<string | null>): Start => {
  const files = draft.files.map(
    (f) => new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.contentType }),
  );
  // The text as the field will have it: it is what is checked and compared.
  const text = draft.html ? textOf(draft.html) : draft.text;
  return { ...draft, text, files, saved: id ?? undefined, formatted };
};

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
    reader.onerror = () => reject(new Error(t("No se pudo leer {name}", { name: file.name })));
    reader.readAsDataURL(file);
  });

const field = "flex min-h-[42px] items-center gap-2 border-b border-border text-[13px] focus-within:border-ring";
const name = "w-[72px] shrink-0 text-subtle-foreground";
const input = "min-w-0 flex-1 bg-transparent outline-none! placeholder:text-subtle-foreground";

/** The address being typed in a list: what follows the last separator. */
const typing = (list: string) => list.slice(list.search(/[^,;]*$/));

/** The addresses already made, in the order they were written: what comes before the one being typed. */
const made = (list: string) =>
  list
    .slice(0, list.length - typing(list).length)
    .split(/[,;]/)
    .map((a) => a.trim())
    .filter(Boolean);

/** The focus goes to the first recipient row, from one that is about to close. */
const backToFirst = () => document.querySelector<HTMLInputElement>("input[data-primary]")?.focus();

/** A list that comes ready, as if each address had been closed with a comma. */
const listed = (list: string) => (list.trim() && !/[,;]\s*$/.test(list) ? `${list.trim()}, ` : list);

/** The list written again from its addresses, and what is being typed after them. */
const joined = (addresses: string[], rest: string) => `${addresses.map((a) => `${a}, `).join("")}${rest}`;

/** What it looks like when it is not an address: the server is the judge, this only points it out. */
const wrong = (a: string) => !/^[^\s@<>]+@[^\s@<>]+$/.test(/<([^>]*)>/.exec(a)?.[1] ?? a);

/** A recipient field that suggests addresses the account has dealt with. */
function RecipientField({ account, label, value, onChange, required, autoFocus, end, onClose, primary }: {
  account: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  autoFocus?: boolean;
  /** What goes at the end of the row. */
  end?: ReactNode;
  /** The first row, where the focus goes back to when another one closes. */
  primary?: boolean;
  /** The row can be closed: with a button, and by itself after a while with nobody in it. */
  onClose?: (hadFocus: boolean) => void;
}) {
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  // Whoever closes it is told whether the focus was in the row, to take it somewhere else only then.
  const close = useRef(() => {});
  close.current = () => onClose?.(!!row.current?.contains(document.activeElement));
  const closable = !!onClose;
  useEffect(() => {
    if (!closable || focused || value !== "") return;
    // Not while the window is in the background: whoever comes back finds the row where it was.
    const timer = setTimeout(() => document.hasFocus() && close.current(), IDLE);
    return () => clearTimeout(timer);
  }, [closable, focused, value]);
  const chips = made(value);
  // Without the space that follows the comma of the last address.
  const rest = typing(value).trimStart();
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<Contact[]>([]);
  const [active, setActive] = useState(-1);
  const part = typing(value).trim();
  useEffect(() => {
    setFound([]);
    if (!open || !part) return;
    let stale = false;
    const timer = setTimeout(() => {
      api.contacts(account, part).then((list) => {
        if (stale) return;
        // Against the addresses already closed, not against the one being typed.
        const listed = made(value).map((a) => a.toLowerCase());
        setFound(list.filter((c) => !listed.some((a) => a === c.email.toLowerCase() || a.endsWith(`<${c.email.toLowerCase()}>`))));
        setActive(-1);
      }, () => {});
    }, 150);
    return () => { stale = true; clearTimeout(timer); };
  }, [account, part, open]);
  const shown = open && found.length > 0;
  const pick = (c: Contact) => {
    onChange(joined([...chips, c.email], ""));
    setOpen(false);
  };
  /** What was typed becomes an address of its own. */
  const settle = () => {
    if (rest.trim()) onChange(joined([...chips, rest.trim()], ""));
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && rest === "" && chips.length > 0) {
      // An address goes whole, never letter by letter.
      onChange(joined(chips.slice(0, -1), ""));
      e.preventDefault();
    } else if (shown && e.key === "ArrowDown") setActive((active + 1) % found.length);
    else if (shown && e.key === "ArrowUp") setActive(active <= 0 ? found.length - 1 : active - 1);
    // Tab takes the one marked or, if none is, the one that is exactly what was typed or else the
    // first: without reaching for the pointer. An address typed in full that nobody suggests stays.
    else if (shown && !e.shiftKey && (e.key === "Enter" || e.key === "Tab")) {
      const typed = rest.trim().toLowerCase();
      const chosen = active >= 0 ? found[active] : (found.find((c) => c.email.toLowerCase() === typed) ?? (typed.includes("@") ? undefined : found[0]));
      if (!chosen) {
        // Not picked: it stays as it was written, and Tab goes on to the next field.
        if (e.key === "Tab") return;
        settle();
      } else pick(chosen);
    } else if (e.key === "Escape" && shown) { setOpen(false); e.stopPropagation(); }
    // Nothing in a row that can be closed: Escape closes it.
    else if (e.key === "Escape" && onClose && value === "") { e.stopPropagation(); close.current(); }
    // Enter in a recipient field never sends the message: the button does.
    else if (e.key === "Enter") settle();
    else return;
    e.preventDefault();
  };
  return (
    <div className="relative">
      {/* The label and what is at the end stay on the first line: the addresses wrap below them. */}
      <div ref={row} className={`${field} items-start! py-[7px]`} onClick={() => box.current?.focus()}>
        <span className={`${name} flex h-7 items-center`}>{label}</span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {chips.map((a, i) => (
            // By address, so that taking one out does not make the others come in again.
            <span key={`${a}#${chips.slice(0, i).filter((b) => b === a).length}`} aria-invalid={wrong(a) || undefined} className="inline-flex h-6 max-w-full items-center gap-0.5 rounded-full bg-primary/6 pl-2.5 pr-0.5 text-[12.5px] [animation:chip-in_140ms_var(--ease-nido)] aria-invalid:text-destructive">
              <span className="min-w-0 truncate">{a}</span>
              <button type="button" tabIndex={-1} className="grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={t("Quitar {name}", { name: a })} onClick={() => onChange(joined(chips.filter((_, j) => j !== i), rest))}>
                <X size={12} aria-hidden />
              </button>
            </span>
          ))}
        <input
          ref={box}
          className={`${input} h-7 min-w-14`}
          aria-label={label}
          data-primary={primary || undefined}
          value={rest}
          onChange={(e) => {
            // A comma or a semicolon closes the address, as pasting a list does.
            const parts = e.target.value.split(/[,;]/);
            const last = parts.pop() ?? "";
            const closed = parts.map((a) => a.trim()).filter(Boolean);
            onChange(joined([...chips, ...closed], last.trimStart()));
            setOpen(true);
          }}
          onKeyDown={keys}
          onFocus={() => setFocused(true)}
          onBlur={() => { setOpen(false); setFocused(false); settle(); }}
          role="combobox"
          aria-expanded={shown}
          aria-controls={shown ? id : undefined}
          aria-autocomplete="list"
          aria-activedescendant={shown && active >= 0 ? `${id}-${active}` : undefined}
          required={required && chips.length === 0}
          autoFocus={autoFocus}
        />
        {/* With the input, at the end of the last line: the addresses use the whole width. */}
        {end && <div className="ml-auto flex h-7 shrink-0 items-center">{end}</div>}
        </div>
        {onClose && (
          <button type="button" className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={t("Quitar {name}", { name: label })} onClick={(e) => { e.stopPropagation(); onClose(true); }}>
            <X size={14} aria-hidden />
          </button>
        )}
      </div>
      {shown && (
        <ul id={id} role="listbox" aria-label={label} className="absolute left-20 top-[calc(100%+4px)] z-50 w-[min(420px,calc(100%-80px))] rounded-xl border border-border bg-popover p-[5px] text-foreground shadow-lg">
          {found.map((c, i) => (
            <li
              key={c.email}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              className="flex h-8 cursor-default items-baseline gap-2 rounded-lg px-2.5 pt-1.5 text-[13px] hover:bg-accent aria-selected:bg-accent"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(c)}
            >
              {c.name && <span className="min-w-0 truncate">{c.name}</span>}
              <span className={`min-w-0 truncate ${c.name ? "text-muted-foreground" : ""}`}>{c.email}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface Props {
  start: Start;
  accounts: string[];
  /** `drafts`: what is kept in Gmail changed. `waiting`: it went to the outbox, and why if it is known. */
  onClose: (drafts: boolean, waiting?: { why?: string | null; undo?: number }) => void;
  /** Nothing to save any more. Returns whether the window may close. */
  onLeave: () => boolean;
  /** Its message left the outbox. */
  onUnqueued: () => Promise<void>;
  /** The code of the dictionary the message is checked with. `null`: it is not. */
  spelling: string | null;
  /** Whether the person wants it checked, which may be without a dictionary yet. */
  checking: boolean;
  onChecking: (on: boolean) => void;
  /** Under the conversation it answers: without title nor subject, and it does not scroll by itself. */
  inline: boolean;
  /** To the settings, to write a signature; `configuring` while they are open. */
  onSignatures: () => void;
  configuring: boolean;
  /** The surest mistakes are fixed while typing. */
  correcting: boolean;
  /** Send holds the message for a few seconds in the outbox: `onClose` says which, as `undo`. */
  holding: boolean;
}

/** What the window can ask of the composer from outside, to make room for something else. */
export interface Control {
  /** Whether something of it would be lost: it has text or a draft in Gmail. */
  dirty: () => boolean;
  /** Keeps it as a draft and closes. */
  save: () => Promise<void>;
  /** Its draft in Gmail, if it has one. */
  saved: () => { account: string; id: string } | null;
  /** Throws away what was written and closes. */
  discard: () => Promise<void>;
}

export function Composer({ start, accounts, control, onClose, onLeave, onUnqueued, spelling, checking, onChecking, inline, onSignatures, configuring, correcting, holding }: Props & { control?: { current: Control | null } }) {
  const [account, setAccount] = useState(start.account);
  const [to, setTo] = useState(listed(start.to));
  const [cc, setCc] = useState(listed(start.cc ?? ""));
  const [bcc, setBcc] = useState(listed(start.bcc ?? ""));
  // Cc and Bcc are out of the way until they are asked for, or they have someone.
  const [showCc, setShowCc] = useState(cc !== "");
  const [showBcc, setShowBcc] = useState(bcc !== "");
  const [answersTo, setAnswersTo] = useState(listed(start.replyTo ?? ""));
  const [showAnswersTo, setShowAnswersTo] = useState(answersTo !== "");
  const [subject, setSubject] = useState(start.subject);
  const [text, setText] = useState(start.text ?? "");
  const [html, setHtml] = useState(start.html ?? null);
  const [files, setFiles] = useState<File[]>(start.files ?? []);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);

  const [status, setStatus] = useState("");
  // The signatures of the account, and the one that goes under the message (`null`: none).
  const [signatures, setSignatures] = useState<Signature[]>([]);
  const [signature, setSignature] = useState<number | null>(null);
  // Until the signatures of the account are known, sending would leave out the default one.
  const [signaturesReady, setSignaturesReady] = useState(false);
  useEffect(() => {
    let active = true;
    setSignaturesReady(false);
    setSignatures([]);
    setSignature(null);
    api.signatures(account).then(
      (list) => {
        if (!active) return;
        setSignatures(list);
        // A draft opened again already has its own in the text.
        const first = start.mode.kind === "draft" ? null : list.find((s) => s.default)?.id ?? null;
        setSignature(first);
        // The one it starts with is not a change of the person: nothing is saved for it.
        if (kept.current.length > 0) kept.current = [...kept.current.slice(0, SIGNATURE), first];
        setSignaturesReady(true);
      },
      (e) => {
        if (!active) return;
        setError(String(e));
        setSignaturesReady(true);
      },
    );
    return () => {
      active = false;
    };
  }, [account, start.mode.kind]);
  // Back from the settings: what was written there is on offer, and the first one is taken.
  const wasConfiguring = useRef(false);
  useEffect(() => {
    if (wasConfiguring.current && !configuring && start.mode.kind !== "draft")
      api.signatures(account).then((list) => {
        setSignatures(list);
        setSignature((id) => (list.some((s) => s.id === id) ? id : signatures.length === 0 ? list.find((s) => s.default)?.id ?? null : null));
      }, (e) => setError(String(e)));
    wasConfiguring.current = configuring;
  }, [configuring]);

  // What the form says now, for the code that runs after a wait, and what Gmail has of it.
  const fields = [account, to, cc, bcc, subject, text, files, html, answersTo, signature] as const;
  const form = useRef(fields);
  form.current = fields;
  // What comes from the outbox is not there: it is saved at once and becomes an ordinary draft.
  const kept = useRef<readonly unknown[]>(start.queued === undefined ? fields : []);
  const queuedId = useRef(start.queued ?? null);
  const unqueue = async () => {
    if (queuedId.current === null) return;
    await api.discardQueued(queuedId.current, false);
    queuedId.current = null;
    await onUnqueued().catch(() => {});
  };
  const saved = useRef(start.saved ? { id: start.saved, account: start.account } : null);
  const touched = useRef(false);
  const closing = useRef(false);
  const changed = () => form.current.some((value, i) => value !== kept.current[i]);

  const draftOf = async ([account, to, cc, bcc, subject, text, files, html, answersTo, signature]: typeof fields): Promise<Draft> => {
    if (files.reduce((n, f) => n + f.size, 0) > MAX_FILES) throw t("los adjuntos pasan de 18 MB");
    const encoded = files.map(async (f) => ({
      name: f.name,
      contentType: f.type || "application/octet-stream",
      data: await base64(f),
    }));
    return { account, mode: start.mode, to, cc, bcc, replyTo: answersTo, subject, text, html, files: await Promise.all(encoded), signature };
  };

  // One request at a time: two saves at once would leave two drafts.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const queued = <T,>(job: () => Promise<T>) => {
    const result = queue.current.then(job);
    queue.current = result.catch(() => {});
    return result;
  };
  // shortcut: each save uploads everything again, attachments included, until they can go apart.
  const keep = async () => {
    if (!changed()) return;
    setStatus(t("Guardando borrador…"));
    try {
      const now = form.current;
      const before = saved.current;
      const draft = await draftOf(now);
      const same = before?.account === draft.account;
      saved.current = { id: await api.saveDraft(draft, same ? before.id : null), account: draft.account };
      kept.current = now;
      touched.current = true;
      // Safe in Gmail: kept in both places, the old version could still be sent.
      await unqueue();
      setStatus(t("Borrador guardado"));
      // Written from another account: the draft moves there.
      if (before && !same) await api.deleteDraft(before.account, before.id);
    } catch (e) {
      setStatus(t("Borrador sin guardar"));
      throw e;
    }
  };
  useEffect(() => {
    if (!changed()) return;
    closing.current = false;
    setStatus("");
    const timer = setTimeout(() => void queued(keep).catch(() => {}), SAVE_AFTER);
    return () => clearTimeout(timer);
  }, fields);

  // Closing the window waits for the draft. If it cannot be saved, closing again leaves anyway.
  const leaving = useRef(onLeave);
  leaving.current = onLeave;
  useEffect(() => {
    keepBeforeGoing(() => queued(keep));
    return () => keepBeforeGoing(null);
  }, []);
  const unsaved = (e: unknown) => t("No se ha podido guardar el borrador: {error}.", { error: String(e) });
  useEffect(() => {
    const listening = getCurrentWindow().onCloseRequested(async (event) => {
      if (stays(event) || closing.current) return;
      closing.current = true;
      try {
        await queued(keep);
        if (leaving.current()) return;
        closing.current = false;
        event.preventDefault();
        void held();
      } catch (e) {
        event.preventDefault();
        void held();
        setError(`${unsaved(e)} ${t("Si cierras otra vez la ventana, se perderá lo último que has escrito.")}`);
      }
    });
    return () => void listening.then((stop) => stop());
  }, []);

  const waiting = useRef<{ why?: string | null; undo?: number }>(undefined);
  const attempt = async (job: () => Promise<void>, failed = (e: unknown) => String(e)) => {
    setError(null);
    setSending(true);
    try {
      await queued(job);
      onClose(touched.current, waiting.current);
    } catch (e) {
      setError(failed(e));
      setSending(false);
    }
  };
  const send = () =>
    attempt(async () => {
      // From another account than its draft: this moves it first.
      if (saved.current && saved.current.account !== account) await keep();
      const sent = await api.send(await draftOf(form.current), saved.current?.id ?? null, queuedId.current, holding);
      if (sent.kind === "rejected") {
        saved.current = sent.draft === null ? null : { id: sent.draft, account };
        touched.current ||= sent.draft !== null;
        throw t("El servidor no ha aceptado el mensaje. Revisa los destinatarios y los adjuntos.");
      }
      if (sent.kind === "draftGone") {
        saved.current = null;
        kept.current = []; // nothing of it is kept any more: closing has to save it again
        throw t("El borrador ya no está en Gmail: puede que ya se haya enviado. Mira en Enviados y, si no está, pulsa Enviar otra vez.");
      }
      if (sent.kind === "waiting") waiting.current = sent;
      if (sent.kind === "held") waiting.current = { undo: sent.id };
      touched.current ||= saved.current !== null;
      kept.current = form.current;
    });
  const leave = () => attempt(keep, unsaved);
  const discard = () =>
    attempt(async () => {
      if (saved.current) {
        await api.deleteDraft(saved.current.account, saved.current.id);
        touched.current = true;
      }
      await unqueue();
      kept.current = form.current;
    });
  const dirty = saved.current !== null || changed();
  useEffect(() => () => { if (control) control.current = null; }, []);
  if (control) control.current = { dirty: () => saved.current !== null || changed(), save: leave, saved: () => saved.current, discard };
  const title = t(({ new: "Mensaje nuevo", reply: "Responder", forward: "Reenviar", forwardAttached: "Reenviar como adjunto", draft: "Borrador" } as const)[start.mode.kind]);

  // Not in a draft opened again: its signature is already part of the text.
  const sign = start.mode.kind !== "draft" && (
    <Menu
      tabIndex={-1}
      label={t("Firma: {name}", { name: signatures.find((s) => s.id === signature)?.name ?? t("Sin firma") })}
      headings={[t("Firma")]}
      align="start"
      className={`${btn.ghost} h-7 gap-1! px-2.5 text-muted-foreground`}
      icon={<><SignatureIcon size={16} strokeWidth={1.7} aria-hidden className="shrink-0" /><ChevronDown size={12} aria-hidden className="shrink-0 opacity-70" /></>}
      groups={[[{ label: t("Sin firma"), checked: signature === null, select: () => setSignature(null) }, ...signatures.map((s) => ({ label: s.name, checked: s.id === signature, select: () => setSignature(s.id) }))], [signatures.length === 0 && { label: t("Crear una firma…"), Icon: Plus, select: onSignatures }]]}
    />
  );

  return (
    <form spellCheck={false} className={`flex flex-col [animation:page-in_220ms_var(--ease-nido)] ${inline ? "" : "min-h-0 flex-1 overflow-y-auto px-[46px] pb-6 pt-8 group-data-[pane=hidden]/mail:px-[max(46px,calc((100%-800px)/2))]"}`} onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {!inline && <h2 className="mb-[18px] font-display text-[30px] font-light leading-[1.12] tracking-[-0.02em]">{title}</h2>}
      <fieldset disabled={sending} aria-label={title} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {start.mode.kind === "new" && accounts.length > 1 && (
          <div className={field}>
            <span className={name} aria-hidden>{t("De")}</span>
            <Menu
              label={t("De: {account}", { account })}
              align="start"
              className="-ml-3 flex h-[30px] min-w-0 max-w-[280px] items-center gap-1.5 rounded-full pl-3 pr-2.5 text-[12.5px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
              icon={<><span className="truncate">{account}</span><ChevronDown size={12} aria-hidden className="shrink-0 opacity-70" /></>}
              groups={[accounts.map((a) => ({ label: a, checked: a === account, select: () => setAccount(a) }))]}
            />
          </div>
        )}
        {/* The message it answers is of this account: another one cannot. */}
        {inline && accounts.length > 1 && <div className={field}><span className={name}>{t("De")}</span><span className="min-w-0 truncate text-[12.5px] text-muted-foreground">{account.slice(account.indexOf(":") + 1)}</span></div>}
        <RecipientField
          account={account}
          label={t("Para")}
          primary
          value={to}
          onChange={setTo}
          required
          autoFocus={!to}
          end={(sign || !showCc || !showBcc || !showAnswersTo) && (
            <span className="flex shrink-0 gap-0.5">
              {/* The row takes the clicks to its field. */}
              {sign && <span className="flex" onClick={(e) => e.stopPropagation()}>{sign}</span>}
              {!showCc && <button type="button" tabIndex={-1} className={`${btn.ghost} h-7 px-2.5 text-xs text-muted-foreground`} onClick={() => setShowCc(true)}>{t("Cc")}</button>}
              {!showBcc && <button type="button" tabIndex={-1} className={`${btn.ghost} h-7 px-2.5 text-xs text-muted-foreground`} onClick={() => setShowBcc(true)}>{t("Cco")}</button>}
              {!showAnswersTo && <button type="button" tabIndex={-1} className={`${btn.ghost} h-7 px-2.5 text-xs text-muted-foreground`} onClick={() => setShowAnswersTo(true)}>{t("Responder a")}</button>}
            </span>
          )}
        />
        {/* Closing takes the addresses out too: nobody stays in the message without showing. The
            focus goes back to "To" first, so that it is not lost with the row. */}
        <Reveal open={showCc}><RecipientField account={account} label={t("Cc")} value={cc} onChange={setCc} autoFocus={cc === ""} onClose={(had) => { if (had) backToFirst(); setCc(""); setShowCc(false); }} /></Reveal>
        <Reveal open={showBcc}><RecipientField account={account} label={t("Cco")} value={bcc} onChange={setBcc} autoFocus={bcc === ""} onClose={(had) => { if (had) backToFirst(); setBcc(""); setShowBcc(false); }} /></Reveal>
        <Reveal open={showAnswersTo}><RecipientField account={account} label={t("Responder a")} value={answersTo} onChange={setAnswersTo} autoFocus={answersTo === ""} onClose={(had) => { if (had) backToFirst(); setAnswersTo(""); setShowAnswersTo(false); }} /></Reveal>
        {(!inline || start.mode.kind !== "reply") && <label className={field}><span className={name}>{t("Asunto")}</span><input className={input} value={subject} onChange={(e) => setSubject(e.target.value)} /></label>}
        <MessageField value={text} html={start.html ?? null} onChange={(text, html) => { setText(text); setHtml(html); }} disabled={sending} autoFocus={!!to} spelling={spelling} correcting={correcting} onError={setError} />
        {start.formatted && <p className="pb-3 text-xs text-muted-foreground">{t("Este borrador tiene formato que Nido no puede editar, como tablas, colores o imágenes. Si lo cambias o lo envías desde aquí, se perderá.")}</p>}
        {start.mode.kind === "reply" && !inline && <p className="pb-3 text-xs text-muted-foreground">{t("El mensaje original se cita al enviar, sin imágenes ni colores.")}</p>}
        {start.mode.kind === "forward" && <p className="pb-3 text-xs text-muted-foreground">{t("El mensaje original se cita al enviar, sin imágenes ni colores, y van sus adjuntos. Para mandarlo tal cual, reenvíalo como adjunto.")}</p>}
        {start.mode.kind === "forwardAttached" && <p className="pb-3 text-xs text-muted-foreground">{t("El mensaje original se adjunta entero al enviar, con sus datos técnicos y sin los destinatarios en copia oculta.")}</p>}
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2 pb-3">
            {files.map((f, i) => (
              <li key={i} className="flex max-w-full items-center gap-2 rounded-xl border border-input py-1 pl-3 pr-1 text-[13px]">
                <span className="min-w-0 truncate">{f.name}</span>
                <span className="shrink-0 text-xs text-subtle-foreground">{size(f.size)}</span>
                <button type="button" className={`${btn.icon} size-7`} aria-label={t("Quitar {name}", { name: f.name })} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={14} aria-hidden /></button>
              </li>
            ))}
          </ul>
        )}
        {error && <p role="alert" className="pb-3 text-[13px]">{error}</p>}
        <div className="flex items-center gap-2 border-t border-border pt-3">
          <button className={`${btn.primary} pl-3.5! pr-[18px]!`} type="submit" disabled={!signaturesReady}><SendHorizontal size={16} strokeWidth={1.6} aria-hidden />{t("Enviar")}</button>
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <label className={`${btn.icon} shrink-0 cursor-pointer text-muted-foreground focus-within:outline-2 focus-within:outline-ring`}>
                <Paperclip size={16} strokeWidth={1.7} aria-hidden />
                <input
                  type="file"
                  multiple
                  aria-label={t("Adjuntar")}
                  className="sr-only"
                  onChange={(e) => {
                    setFiles([...files, ...Array.from(e.target.files ?? [])]);
                    e.target.value = "";
                  }}
                />
              </label>
            </Tooltip.Trigger>
            <Tip>{t("Adjuntar")}</Tip>
          </Tooltip.Root>
          <IconButton label={t("Revisar la ortografía")} aria-pressed={checking} className={`${btn.icon} shrink-0 text-muted-foreground aria-pressed:bg-primary/14 aria-pressed:text-foreground`} onClick={() => onChecking(!checking)}><SpellCheck size={16} strokeWidth={1.7} aria-hidden /></IconButton>
          <span role="status" className="ml-auto min-w-0 truncate text-xs text-subtle-foreground">{status}</span>
          <button className={`${btn.ghost} shrink-0 text-muted-foreground`} type="button" onClick={dirty && !discarding ? () => setDiscarding(true) : () => void discard()}>
            {discarding ? t("Se perderá lo escrito. Descartar") : t("Descartar")}
          </button>
          {dirty && <button className={`${btn.ghost} shrink-0 text-muted-foreground`} type="button" onClick={() => void leave()}>{t("Guardar y cerrar")}</button>}
        </div>
      </fieldset>
    </form>
  );
}
