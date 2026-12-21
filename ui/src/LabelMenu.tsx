import { locale, t } from "./i18n";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Popover, Tooltip } from "radix-ui";
import { Check, Tag } from "lucide-react";
import { type Label, type Place, api } from "./api";
import { Tip, btn, menuBox } from "./components/ui";
import { fold } from "./format";

interface Props {
  /** `undefined` if the conversations are of several accounts: each one has its own labels. */
  account: string | undefined;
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

function Labels({ account, ids, place, onPick }: Props & { account: string }) {
  const [labels, setLabels] = useState<Label[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  // Asked once, when the menu opens: what it acts on does not change meanwhile.
  useEffect(() => {
    let active = true;
    api
      .threadLabels(account, ids, place)
      .then((all) => active && setLabels(all.sort((a, b) => a.name.localeCompare(b.name, locale()))))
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
  const note = labels?.length === 0 ? t("Esta cuenta no tiene etiquetas") : shown?.length === 0 ? t("Ninguna etiqueta coincide") : null;
  return (
    <div ref={box} onKeyDown={move} className="flex min-h-0 flex-col">
      <input
        aria-label={t("Buscar etiqueta")}
        placeholder={t("Etiquetar como…")}
        value={query}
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
              <Tag size={16} aria-hidden className="shrink-0 text-subtle-foreground" />
              <span className="min-w-0 flex-1 truncate">{l.name}</span>
              {all && <Check size={14} aria-hidden className="shrink-0 text-primary" />}
              {some && <span aria-hidden className="mx-0.5 h-0.5 w-2.5 shrink-0 rounded-[1px] bg-primary" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const content = () => ({ "aria-label": t("Etiquetar como"), sideOffset: 4, collisionPadding: 8, className: `${menuBox} flex max-h-[360px] flex-col` });

/** The labels of the conversations: ticked if all of them carry it, a dash if only some do. A popover
 *  and not a `Menu`: a Radix menu takes the keyboard away from a text field inside it. */
export function LabelMenu({ account, disabled, onPick, ...rest }: Props & { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <Popover.Trigger className={btn.icon} aria-label={t("Etiquetar como")} disabled={disabled || !account}>
            <Tag size={16} strokeWidth={1.6} aria-hidden />
          </Popover.Trigger>
        </Tooltip.Trigger>
        {!open && <Tip>{t("Etiquetar como")}</Tip>}
      </Tooltip.Root>
      <Popover.Portal>
        <Popover.Content {...content()}>
          {account && <Labels account={account} {...rest} onPick={(mailbox, on) => { setOpen(false); onPick(mailbox, on); }} />}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The same, opened at a point of the window (from a right-click menu). */
export function LabelsAt({ x, y, onPick, onClose, ...rest }: Props & { account: string; x: number; y: number; onClose: () => void }) {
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
