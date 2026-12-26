import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BookPlus, EyeOff } from "lucide-react";
import { t } from "./i18n";
import { api } from "./api";
import { fill, rangeOf, read, select, selected } from "./editable";
import { RightClick } from "./components/ui";
import { FormatBar } from "./FormatBar";

/** Without typing, before the text is checked. */
const CHECK_AFTER = 300;

type Range = [start: number, end: number];

/** The marks of `before` that are still in `now`: an edit moves what follows it and drops what it touches. */
function moved(marks: Range[], before: string, now: string): Range[] {
  if (before === now) return marks;
  const shortest = Math.min(before.length, now.length);
  let head = 0;
  while (head < shortest && before[head] === now[head]) head++;
  let tail = 0;
  while (tail < shortest - head && before.at(-1 - tail) === now.at(-1 - tail)) tail++;
  const shift = now.length - before.length;
  return marks.flatMap(([start, end]): Range[] =>
    end < head ? [[start, end]] : start > before.length - tail ? [[start + shift, end + shift]] : [],
  );
}

/** Without what surrounds it, to compare it. */
const bare = (typed: string) => typed.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "").toLowerCase();

const shared = "w-full whitespace-pre-wrap py-[18px] leading-[1.7] [overflow-wrap:break-word]";

/** Where the message is written. The element keeps the text: `value` and `html` are only what it starts with. */
export function MessageField({ value, html, onChange, disabled, autoFocus, spelling, correcting, onError, signature }: {
  value: string;
  /** Already sanitised. `null`: without formatting. */
  html: string | null;
  onChange: (text: string, html: string) => void;
  disabled: boolean;
  autoFocus: boolean;
  /** The code of the dictionary. `null`: not checked. */
  spelling: string | null;
  correcting: boolean;
  onError: (error: string) => void;
  /** It is a signature that is written, not a message. */
  signature?: boolean;
}) {
  const field = useRef<HTMLDivElement>(null);
  // Nothing written and no quote or list started: a quote with nothing in it is not an empty field.
  const [blank, setBlank] = useState(value === "" && !html);
  const looksBlank = (root: HTMLElement) => read(root).text === "" && !root.querySelector("blockquote, ul, ol");
  useLayoutEffect(() => {
    const root = field.current!;
    fill(root, value, html);
    setBlank(looksBlank(root));
    if (autoFocus) root.focus();
    const before = (e: InputEvent) => {
      if (!e.dataTransfer && !/^insertFrom(Paste|Drop)/.test(e.inputType)) return;
      // What comes from elsewhere brings styles and images of its own: only its text goes in.
      e.preventDefault();
      const [to] = e.getTargetRanges();
      if (to) getSelection()?.setBaseAndExtent(to.startContainer, to.startOffset, to.endContainer, to.endOffset);
      const text = e.dataTransfer?.getData("text/plain").replace(/\r\n?/g, "\n");
      if (text) document.execCommand("insertText", false, text);
    };
    root.addEventListener("beforeinput", before);
    return () => root.removeEventListener("beforeinput", before);
  }, []);
  const [checked, setChecked] = useState<{ text: string; marks: Range[] }>({ text: "", marks: [] });
  // In lower case. Only for this message.
  const [skipped, setSkipped] = useState<string[]>([]);
  // Where the last letter was typed: the word that ends there may be half written.
  const [typing, setTyping] = useState<number | null>(null);
  const [word, setWord] = useState<{ range: Range; text: string; suggestions: string[] | null } | null>(null);
  // What was chosen in the menu, for when the field has the focus back.
  const chosen = useRef<string | null>(null);

  // What was corrected while typing (the last first), to put the cursor back if it is undone, and what was undone.
  const fixes = useRef<{ start: number; typed: string; caret: number }[]>([]);
  const refused = useRef(new Set<string>());
  const composing = useRef(false);

  /** Writes over a range as if it was typed. Obsolete, but the only way that Ctrl Z undoes. */
  const replace = ([start, end]: Range, text: string) => {
    if (field.current) select(field.current, start, end);
    document.execCommand("insertText", false, text);
  };
  /** Corrects the word before the space that was just typed. */
  const correct = async (text: string, caret: number) => {
    const typed = /(\S+)\s$/.exec(text.slice(0, caret))?.[1];
    if (!typed || !spelling) return;
    const start = caret - 1 - typed.length;
    const quoted = text[text.lastIndexOf("\n", start - 1) + 1] === ">";
    if (quoted || skipped.includes(bare(typed)) || refused.current.has(bare(typed))) return;
    const right = await api.correctSpelling(typed, spelling).catch(() => null);
    const f = field.current;
    // Meanwhile more may have been written, or the person be somewhere else.
    if (right === null || !f || document.activeElement !== f || composing.current) return;
    const [now, to] = selected(f) ?? [-1, -1];
    if (now !== to || now < caret || read(f).text.slice(start, caret - 1) !== typed) return;
    fixes.current.unshift({ start, typed, caret: now });
    const scroll = f.scrollTop;
    replace([start, start + typed.length], right);
    select(f, now + right.length - typed.length);
    f.scrollTop = scroll;
  };
  /** Undoing a correction leaves its word selected, and the next letter would erase it. */
  const undone = (root: HTMLElement, text: string) => {
    const [start, end] = selected(root) ?? [0, 0];
    const fix = fixes.current.find((x) => x.start === start && text.slice(start, end) === x.typed);
    if (!fix) return;
    refused.current.add(bare(fix.typed));
    select(root, fix.caret);
  };

  useEffect(() => {
    if (!spelling) return setChecked({ text: "", marks: [] });
    let latest = true;
    const timer = setTimeout(() => {
      // Without an answer there are no marks: writing goes on as always.
      api.checkSpelling(value, spelling).then((marks) => latest && setChecked({ text: value, marks })).catch(() => {});
    }, CHECK_AFTER);
    return () => {
      latest = false;
      clearTimeout(timer);
    };
  }, [value, spelling]);

  const marks = moved(checked.marks, checked.text, value).filter(
    ([start, end]) => end !== typing && !skipped.includes(value.slice(start, end).toLowerCase()),
  );

  /** The marked word under the pointer or, from the keyboard, under the cursor. */
  const pointed = (e: React.MouseEvent) => {
    if (e.button === 2) {
      const at = ranges.current.findIndex((m) =>
        [...m.getClientRects()].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom),
      );
      return marks[at];
    }
    const caret = (field.current && selected(field.current)?.[0]) ?? -1;
    return marks.find(([start, end]) => start <= caret && caret <= end);
  };
  const open = (e: React.MouseEvent) => {
    const range = pointed(e);
    if (!range || !spelling) return e.preventDefault();
    const text = value.slice(...range);
    setWord({ range, text, suggestions: null });
    const show = (suggestions: string[]) => setWord((w) => (w?.text === text ? { ...w, suggestions } : w));
    api.suggestSpelling(text, spelling).then(show).catch(() => show([]));
  };
  const closed = (e: Event) => {
    const next = chosen.current;
    chosen.current = null;
    if (next === null || !word || !field.current) return;
    e.preventDefault();
    field.current.focus();
    if (value.slice(...word.range) !== word.text) return;
    replace(word.range, next);
  };

  // Over the text without touching it: what is written stays clean.
  const ranges = useRef<globalThis.Range[]>([]);
  useLayoutEffect(() => {
    const root = field.current;
    if (!root) return;
    const { pieces } = read(root);
    ranges.current = marks.map(([start, end]) => rangeOf(root, pieces, start, end));
    CSS.highlights?.set("spelling", new Highlight(...ranges.current));
  });
  useEffect(() => () => void CSS.highlights?.delete("spelling"), []);

  return (
    <>
    <FormatBar field={field} disabled={disabled} />
    <div className="relative flex min-h-40 flex-1">
      {blank && <p aria-hidden className={`${shared} pointer-events-none absolute inset-0 text-subtle-foreground`}>{signature ? t("Escribe la firma") : t("Escribe el mensaje")}</p>}
      <RightClick
        // Until the suggestions arrive: the items would move under the pointer or the keyboard.
        disabled={!word?.suggestions}
        onClosed={closed}
        groups={() => !word ? [] : [
          word.suggestions?.length
            ? word.suggestions.map((s) => ({ label: s, select: () => { chosen.current = s; } }))
            : [{ label: word.suggestions ? t("Sin sugerencias") : t("Buscando sugerencias…"), disabled: true, select: () => {} }],
          [
            { label: t("Omitir"), Icon: EyeOff, select: () => setSkipped([...skipped, word.text.toLowerCase()]) },
            {
              label: t("Añadir al diccionario"),
              Icon: BookPlus,
              select: () => void api.addWord(word.text).then(
                () => setSkipped((s) => [...s, word.text.toLowerCase()]),
                (e) => onError(String(e)),
              ),
            },
          ],
        ]}
      >
        <div
          ref={field}
          role="textbox"
          aria-multiline
          aria-label={signature ? t("Firma") : t("Mensaje")}
          aria-placeholder={signature ? t("Escribe la firma") : t("Escribe el mensaje")}
          aria-disabled={disabled}
          contentEditable={!disabled}
          tabIndex={0}
          className={`${shared} written relative select-text overflow-y-auto outline-none!`}
          onInput={(e) => {
            const root = e.currentTarget;
            const { text } = read(root);
            setBlank(looksBlank(root));
            const caret = selected(root)?.[1] ?? text.length;
            setTyping(caret);
            onChange(text, root.innerHTML);
            const { inputType } = e.nativeEvent as InputEvent;
            if (inputType === "historyUndo") undone(root, text);
            else if (correcting && ["insertText", "insertParagraph", "insertLineBreak"].includes(inputType)) void correct(text, caret);
          }}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; }}
          onSelect={(e) => selected(e.currentTarget)?.[0] !== typing && setTyping(null)}
          onBlur={() => setTyping(null)}
          // A link here is text: following it would take the window away, even while it is being sent.
          onClick={(e) => e.preventDefault()}
          onAuxClick={(e) => e.preventDefault()}
          onContextMenu={open}
        />
      </RightClick>
    </div>
    </>
  );
}
