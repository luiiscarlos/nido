import { type Text, t } from "./i18n";
import { type KeyboardEvent, type RefObject } from "react";
import { Popover } from "radix-ui";
import { menuBox } from "./components/ui";

// What is typed is the same in every language; only the example changes.
const words: { insert: string; example: Text; what: Text }[] = [
  { insert: "from: ", example: "from: ana", what: "Remitente" },
  { insert: "to: ", example: "to: luis@ejemplo.com", what: "Destinatario o en copia" },
  { insert: "subject: ", example: "subject: factura", what: "Asunto" },
  { insert: "in: ", example: "in: sent", what: "Bandeja o etiqueta" },
  { insert: "since: ", example: "since: 2026-03", what: "Desde esa fecha" },
  { insert: "before: ", example: "before: 2026-03-15", what: "Antes de esa fecha" },
  { insert: "is: ", example: "is: unread", what: "O read, starred, flagged" },
  { insert: "has: attachment ", example: "has: attachment", what: "Con adjuntos" },
];
const joiners: { example: Text; what: Text }[] = [
  { example: "from: ana AND is: unread", what: "Las dos cosas" },
  { example: "from: ana OR from: luis", what: "Una u otra" },
];

const line = "flex h-8 w-full shrink-0 items-center justify-between gap-3 rounded-lg px-2.5 text-left text-[13px]";

interface Props {
  /** The search box, which it goes under and whose field keeps the focus. */
  box: RefObject<HTMLFormElement | null>;
  /** The list, for the arrow keys of the field. */
  list: RefObject<HTMLDivElement | null>;
  onPick: (text: string) => void;
  onClose: () => void;
}

/** The words that the search understands, each with an example. Pressing one writes it. */
export function SearchHelp({ box, list, onPick, onClose }: Props) {
  const move = (e: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const stops = [box.current!.querySelector("input")!, ...e.currentTarget.querySelectorAll("button")];
    stops[stops.indexOf(document.activeElement as HTMLButtonElement) + step]?.focus();
  };
  // Pressing or focusing the search box itself does not close it.
  const keep = (e: Event) => { if (box.current?.contains(e.target as Node)) e.preventDefault(); };
  return (
    <Popover.Root open onOpenChange={(open) => !open && onClose()}>
      <Popover.Anchor virtualRef={box as RefObject<HTMLFormElement>} />
      <Popover.Portal>
        <Popover.Content
          ref={list}
          aria-label={t("Palabras para buscar")}
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className={`${menuBox} flex w-(--radix-popover-trigger-width) min-w-[340px] flex-col`}
          onKeyDown={move}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={keep}
        >
          {words.map((w) => (
            <button key={w.insert} type="button" className={`${line} outline-none! hover:bg-accent focus:bg-accent`} onPointerDown={(e) => e.preventDefault()} onClick={() => onPick(w.insert)}>
              <span>{t(w.example)}</span>
              <span className="truncate text-subtle-foreground">{t(w.what)}</span>
            </button>
          ))}
          <div role="separator" className="mx-2.5 my-[5px] h-px shrink-0 bg-border" />
          {joiners.map((j) => (
            <p key={j.example} className={line}>
              <span>{t(j.example)}</span>
              <span className="truncate text-subtle-foreground">{t(j.what)}</span>
            </p>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
