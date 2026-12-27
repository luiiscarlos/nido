import { type Text, locale, t } from "./i18n";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Popover } from "radix-ui";
import { Check, Plus } from "lucide-react";
import { type Label, type Place, api } from "./api";
import { LabelIcon, btn, menuBox } from "./components/ui";
import { fold } from "./format";

interface Props {
  account: string;
  ids: string[];
  place: Place;
  /** `on`: put it on all of them; otherwise, take it off. */
  onPick: (mailbox: string, on: boolean) => void;
}

/** Whether some word of `name` starts what was typed (already folded). */
const matches = (name: string, query: string) => {
  const text = fold(name);
  for (let i = text.indexOf(query); i >= 0; i = text.indexOf(query, i + 1))
    if (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1])) return true;
  return false;
};

function Labels({ account, ids, place, onPick }: Props) {
  const [labels, setLabels] = useState<Label[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [canCreate, setCanCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Asked once, when the menu opens: what it acts on does not change meanwhile.
  useEffect(() => {
    let active = true;
    api
      .threadLabels(account, ids, place)
      .then((all) => {
        if (!active) return;
        setLabels(all.labels.sort((a, b) => a.name.localeCompare(b.name, locale())));
        setCanCreate(all.create);
      })
      .catch((e) => active && setError(String(e)));
    return () => {
      active = false;
    };
  }, []);
  const move = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const stops = [...box.current!.querySelectorAll<HTMLElement>("input,button")];
    stops[stops.indexOf(document.activeElement as HTMLElement) + step]?.focus();
  };
  const shown = labels?.filter((l) => matches(l.name, fold(query.trim())));
  const name = query.trim();
  const creating = canCreate && name !== "" && !labels?.some((l) => l.name.toLowerCase() === name.toLowerCase());
  // Closed while the label was being made: it is not put on anything.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);
  const create = () => {
    setBusy(true);
    setError(null);
    api.createLabel(account, name).then((id) => { if (open.current) onPick(id, true); }).catch((e) => { setError(String(e)); setBusy(false); });
  };
  const note = creating ? null : labels?.length === 0 ? t("Esta cuenta no tiene etiquetas") : shown?.length === 0 ? t("Ninguna etiqueta coincide") : null;
  return (
    <div ref={box} onKeyDown={move} className="flex min-h-0 flex-col">
      <input
        aria-label={t("Buscar etiqueta")}
        placeholder={t("Etiquetar como…")}
        value={query}
        maxLength={225}
        onChange={(e) => setQuery(e.target.value)}
        className="mb-[5px] h-8 w-full shrink-0 rounded-lg border border-border bg-muted px-2.5 text-[13px] outline-none! placeholder:text-subtle-foreground focus:border-primary"
      />
      {error && <p role="alert" className="px-2.5 py-1.5 text-[13px]">{error}</p>}
      {note && <p role="status" className="px-2.5 py-1.5 text-[13px] text-subtle-foreground">{note}</p>}
      <div role="group" aria-label={t("Etiquetas")} className="min-h-0 overflow-y-auto">
        {shown?.map((l) => {
          const all = l.threads === ids.length;
          const some = l.threads > 0 && !all;
          return (
            <button
              key={l.id}
              type="button"
              role="checkbox"
              aria-checked={some ? "mixed" : all}
              title={l.name}
              onClick={() => onPick(l.id, !all)}
              className="mb-px flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] outline-none! last:mb-0 hover:bg-accent focus:bg-accent"
            >
              <LabelIcon color={l.color ?? undefined} size={16} className="shrink-0 text-subtle-foreground" />
              <span className="min-w-0 flex-1 truncate">{l.name}</span>
              {all && <Check size={14} aria-hidden className="shrink-0 text-primary" />}
              {some && <span aria-hidden className="mx-0.5 h-0.5 w-2.5 shrink-0 rounded-[1px] bg-primary" />}
            </button>
          );
        })}
      </div>
      {creating && (
        <button type="button" disabled={busy} onClick={create} className="mt-1 flex h-8 w-full shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] outline-none! hover:bg-accent focus:bg-accent disabled:opacity-45">
          <Plus size={16} aria-hidden className="shrink-0 text-subtle-foreground" />
          <span className="min-w-0 flex-1 truncate">{t("Crear «{name}»", { name })}</span>
        </button>
      )}
    </div>
  );
}

/** Asks for the name of a label, next to `at`. `onSave` answers once it is done. */
export function LabelName({ at, title, name = "", action, onSave, onClose }: { at: HTMLElement; title: string; name?: string; action: string; onSave: (name: string) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const point = useRef(at);
  const next = text.trim();
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={point} />
      <Popover.Portal>
        {/* Escape closes this, and not the edition of the sidebar under it. */}
        <Popover.Content aria-label={title} align="start" sideOffset={4} collisionPadding={8} className={`${menuBox} p-2.5!`} onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()} onCloseAutoFocus={(e) => { e.preventDefault(); at.focus(); }}>
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (busy || !next) return;
              if (next === name) return onClose();
              setBusy(true);
              setError(null);
              onSave(next).then(onClose, (e) => { setError(String(e)); setBusy(false); });
            }}
          >
            <input
              aria-label={t("Nombre de la etiqueta")}
              placeholder={t("Nombre de la etiqueta")}
              value={text}
              maxLength={225}
              onFocus={(e) => e.target.select()}
              onChange={(e) => setText(e.target.value)}
              className="h-8 w-full rounded-lg border border-border bg-muted px-2.5 text-[13px] outline-none! placeholder:text-subtle-foreground focus:border-primary"
            />
            {error && <p role="alert" className="text-[13px]">{error}</p>}
            <button type="submit" disabled={busy || !next} className={`${btn.primary} justify-center`}>{action}</button>
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const hues: Text[] = ["Rojo", "Naranja", "Amarillo", "Verde", "Turquesa", "Azul", "Morado", "Rosa"];

/** The colours a label can have, next to it. `onPick` answers once it is painted. */
export function LabelColors({ at, name, colors, color, onPick, onClose }: { at: HTMLElement; name: string; colors: string[]; color?: string | null; onPick: (color: string) => Promise<void>; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const point = useRef(at);
  const move = (e: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: hues.length, ArrowUp: -hues.length }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...e.currentTarget.querySelectorAll("button")];
    all[all.indexOf(document.activeElement as HTMLButtonElement) + step]?.focus();
  };
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={point} />
      <Popover.Portal>
        <Popover.Content aria-label={t("Color de «{name}»", { name })} align="start" sideOffset={4} collisionPadding={8} className={`${menuBox} p-2.5!`} onCloseAutoFocus={(e) => { e.preventDefault(); at.focus(); }}>
          {error && <p role="alert" className="pb-2 text-[13px]">{error}</p>}
          <div className="grid grid-cols-8 gap-1" onKeyDown={move}>
            {colors.map((c, i) => (
              <button
                key={c}
                type="button"
                aria-label={`${t(hues[i % hues.length])} ${Math.floor(i / hues.length) + 1}`}
                aria-pressed={c === color}
                aria-disabled={busy}
                className="grid size-6 place-items-center rounded-full text-white"
                style={{ background: c }}
                onClick={() => {
                  if (busy) return;
                  setBusy(true);
                  setError(null);
                  onPick(c).then(onClose, (e) => { setError(String(e)); setBusy(false); });
                }}
              >
                {c === color && <Check size={14} strokeWidth={3} aria-hidden className="drop-shadow-[0_0_1px_#000]" />}
              </button>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const content = () => ({ "aria-label": t("Etiquetar como"), sideOffset: 4, collisionPadding: 8, className: `${menuBox} flex max-h-[360px] flex-col` });

/** The labels of the conversations, at a point of the window: ticked if all of them carry it, a dash
 *  if only some do. A popover and not a `Menu`: a Radix menu takes the keyboard away from a text
 *  field inside it. */
export function LabelsAt({ x, y, onPick, onClose, ...rest }: Props & { x: number; y: number; onClose: () => void }) {
  const point = useRef({ getBoundingClientRect: () => new DOMRect(x, y, 0, 0) });
  // Radix only gives the focus back to a trigger of its own.
  const [before] = useState(() => document.activeElement);
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={point} />
      <Popover.Portal>
        <Popover.Content
          {...content()}
          align="start"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (before instanceof HTMLElement) before.focus();
          }}
        >
          <Labels {...rest} onPick={(mailbox, on) => { onClose(); onPick(mailbox, on); }} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
