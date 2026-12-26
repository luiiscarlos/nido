import { type Text, t } from "./i18n";
import { type KeyboardEvent, type RefObject } from "react";
import { Popover } from "radix-ui";
import { menuBox } from "./components/ui";

// The words are the same in every language; only the example changes.
const words: { word: string; example: Text; what: Text; /** The example is all there is to write. */ whole?: boolean }[] = [
  { word: "from:", example: "ana", what: "Remitente" },
  { word: "to:", example: "luis@ejemplo.com", what: "Destinatario o en copia" },
  { word: "subject:", example: "factura", what: "Asunto" },
  { word: "in:", example: "sent", what: "Bandeja o etiqueta" },
  { word: "since:", example: "2026-03", what: "Desde esa fecha" },
  { word: "before:", example: "2026-03-15", what: "Antes de esa fecha" },
  { word: "is:", example: "unread", what: "O read, starred, flagged" },
  { word: "has:", example: "attachment", what: "Con adjuntos", whole: true },
];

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
          // Before it closes, or the focus would be lost with the row that has it.
          onEscapeKeyDown={() => box.current?.querySelector("input")?.focus()}
          onInteractOutside={keep}
        >
          {words.map((w) => (
            <button key={w.word} type="button" className="flex h-8 w-full shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-left text-[13px] text-subtle-foreground outline-none! hover:bg-accent focus:bg-accent" onPointerDown={(e) => e.preventDefault()} onClick={() => onPick(w.whole ? `${w.word} ${w.example} ` : `${w.word} `)}>
              <span className="text-foreground">{w.word}</span>
              <span>{t(w.example)}</span>
              <span className="ml-auto truncate pl-3">{t(w.what)}</span>
            </button>
          ))}
          <p className="mx-2.5 mt-[5px] shrink-0 border-t border-border pb-1.5 pt-2 text-xs leading-[1.45] text-subtle-foreground">{t("Une varias con AND si deben cumplirse todas, o con OR si basta con una.")}</p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
