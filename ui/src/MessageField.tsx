import { type UIEvent, useEffect, useRef, useState } from "react";
import { BookPlus, EyeOff } from "lucide-react";
import { t } from "./i18n";
import { api } from "./api";
import { RightClick } from "./components/ui";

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

// The field and its copy have to break the lines at the same places.
const shared = "w-full whitespace-pre-wrap py-[18px] leading-[1.7] [overflow-wrap:break-word] [scrollbar-gutter:stable]";

/** Where the message is written. A textarea cannot underline, so a copy of the text behind it does. */
export function MessageField({ value, onChange, autoFocus, spelling, correcting, onError }: {
  value: string;
  onChange: (text: string) => void;
  autoFocus: boolean;
  /** The code of the dictionary. `null`: not checked. */
  spelling: string | null;
  correcting: boolean;
  onError: (error: string) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const copy = useRef<HTMLDivElement>(null);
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
    field.current?.setSelectionRange(start, end);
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
    const now = f.selectionStart;
    if (now !== f.selectionEnd || now < caret || f.value.slice(start, caret - 1) !== typed) return;
    fixes.current.unshift({ start, typed, caret: now });
    const scroll = f.scrollTop;
    replace([start, start + typed.length], right);
    f.setSelectionRange(now + right.length - typed.length, now + right.length - typed.length);
    f.scrollTop = scroll;
  };
  /** Undoing a correction leaves its word selected, and the next letter would erase it. */
  const undone = (f: HTMLTextAreaElement) => {
    const fix = fixes.current.find((x) => x.start === f.selectionStart && f.value.slice(f.selectionStart, f.selectionEnd) === x.typed);
    if (!fix) return;
    refused.current.add(bare(fix.typed));
    f.setSelectionRange(fix.caret, fix.caret);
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

  // The copy does not scroll on its own.
  const follow = (e?: UIEvent) => {
    if (copy.current && field.current && (!e || e.target === field.current)) copy.current.scrollTop = field.current.scrollTop;
  };
  useEffect(() => follow(), [value, marks.length]);

  /** The marked word under the pointer or, from the keyboard, under the cursor. */
  const pointed = (e: React.MouseEvent) => {
    if (e.button === 2) {
      const at = [...(copy.current?.querySelectorAll("mark") ?? [])].findIndex((m) =>
        [...m.getClientRects()].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom),
      );
      return marks[at];
    }
    const caret = field.current?.selectionStart ?? -1;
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

  const pieces = marks.map(([start, end], i) => (
    <span key={i}>
      {value.slice(i ? marks[i - 1][1] : 0, start)}
      <mark className="bg-transparent text-transparent underline decoration-destructive decoration-wavy decoration-1 underline-offset-[3px] [text-decoration-skip-ink:none]">{value.slice(start, end)}</mark>
    </span>
  ));
  return (
    <div className="relative flex min-h-40 flex-1">
      <div ref={copy} aria-hidden className={`${shared} pointer-events-none absolute inset-0 select-none overflow-hidden text-transparent`}>
        {pieces}
        {/* A last line that is empty counts too. */}
        {value.slice(marks.at(-1)?.[1] ?? 0)}{"\n"}
      </div>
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
        <textarea
          ref={field}
          className={`${shared} relative resize-none bg-transparent outline-none! placeholder:text-subtle-foreground`}
          aria-label={t("Mensaje")}
          placeholder={t("Escribe el mensaje")}
          value={value}
          autoFocus={autoFocus}
          onChange={(e) => {
            setTyping(e.target.selectionStart);
            onChange(e.target.value);
            const { inputType } = e.nativeEvent as InputEvent;
            if (inputType === "historyUndo") undone(e.target);
            else if (correcting && (inputType === "insertText" || inputType === "insertLineBreak")) void correct(e.target.value, e.target.selectionStart);
          }}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; }}
          onSelect={(e) => e.currentTarget.selectionStart !== typing && setTyping(null)}
          onBlur={() => setTyping(null)}
          onScroll={follow}
          onContextMenu={open}
        />
      </RightClick>
    </div>
  );
}
