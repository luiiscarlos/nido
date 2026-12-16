import { useEffect, useRef } from "react";
import { Pin, Search, Star } from "lucide-react";
import { btn } from "./components/ui";
import type { Thread } from "./api";
import { shortDate } from "./format";

export interface Open {
  account: string;
  id: string;
  message: string;
  pinned: boolean;
  starred: boolean;
}

interface Props {
  title: string;
  open: Open | null;
  onOpen: (t: Open) => void;
  pinned: Thread[];
  threads: Thread[];
  more: boolean;
  loading: boolean;
  onMore: () => void;
  query: string;
  onQuery: (q: string) => void;
  onSubmit: () => void;
  notice: string | null;
  snippet: boolean;
}

function Row({ t, selected, snippet, onOpen }: { t: Thread; selected: boolean; snippet: boolean; onOpen: () => void }) {
  const unread = t.unread > 0;
  return (
    <li>
      <button
        aria-current={selected || undefined}
        onClick={onOpen}
        className={`relative block w-full border-b border-border pl-[42px] pr-5 pt-[13px] text-left hover:bg-muted aria-[current]:bg-accent ${snippet ? "h-[104px]" : "h-[69px]"}`}
      >
        {t.starred && (
          <Star size={14} aria-label="Destacada" className="absolute left-4 top-[38px] fill-current text-muted-foreground" />
        )}
        {unread && !t.starred && (
          <span role="img" aria-label="No leída" className="absolute left-[19px] top-[41px] size-2 rounded-full bg-muted-foreground" />
        )}
        <span className="flex items-baseline gap-2.5 leading-[21px]">
          <span className={`min-w-0 flex-1 truncate ${unread ? "font-[660]" : "font-medium"}`}>{t.from}</span>
          {t.messages > 1 && <span className="text-xs tabular-nums text-subtle-foreground">{t.messages}</span>}
          <time className="text-[13px] tabular-nums text-subtle-foreground">{shortDate(t.date)}</time>
        </span>
        <span className={`mt-px block truncate leading-[21px] ${unread ? "text-foreground" : "text-muted-foreground"}`}>{t.subject}</span>
        {snippet && <span className={`line-clamp-2 text-[13px] leading-[18px] ${selected ? "text-muted-foreground" : "text-subtle-foreground"}`}>{t.snippet}</span>}
      </button>
    </li>
  );
}

const section = "flex items-center gap-1.5 px-[18px] pb-0.5 pt-2 text-[11.5px] text-muted-foreground";

export function ThreadList(props: Props) {
  const { title, open, onOpen, pinned, threads, more, loading, onMore } = props;
  const row = (t: Thread) => (
    <Row
      key={`${t.account}/${t.id}`}
      t={t}
      snippet={props.snippet}
      selected={open?.account === t.account && open.id === t.id}
      onOpen={() =>
        onOpen({ account: t.account, id: t.id, message: t.message, pinned: pinned.includes(t), starred: t.starred })
      }
    />
  );
  const empty = !loading && pinned.length === 0 && threads.length === 0;
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);
  return (
    <section className="flex min-h-0 flex-col border-r border-border" aria-label={title}>
      <header className="border-b border-border px-[18px] pb-3 pt-[18px]">
        <h1 className="truncate font-display text-2xl font-light leading-7">{title}</h1>
        <form
          role="search"
          className="mt-3 flex h-[34px] items-center gap-3 rounded-full bg-muted px-3 text-subtle-foreground focus-within:outline-2 focus-within:outline-ring"
          onSubmit={(e) => { e.preventDefault(); props.onSubmit(); }}
        >
          <Search size={16} strokeWidth={1.7} aria-hidden />
          <input
            ref={search}
            type="search"
            aria-label="Buscar en todo el correo"
            placeholder="Buscar en todo el correo"
            maxLength={500}
            value={props.query}
            onChange={(e) => props.onQuery(e.target.value)}
            className="min-w-0 flex-1 text-foreground outline-none! placeholder:text-subtle-foreground"
          />
          <kbd className="rounded-md bg-accent px-1.5 font-sans text-[11px] text-muted-foreground">Ctrl K</kbd>
        </form>
        {props.notice && <p role="status" className="mt-2 text-xs text-muted-foreground">{props.notice}</p>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ul>
          {pinned.length > 0 && <li className={section}><Pin size={12} aria-hidden />Fijadas</li>}
          {pinned.map(row)}
          {pinned.length > 0 && threads.length > 0 && <li className={section}>Resto</li>}
          {threads.map(row)}
        </ul>
        {empty && <p className="m-6 text-center text-muted-foreground">No hay conversaciones.</p>}
        {more && (
          <div className="flex justify-center p-3">
            <button className={btn.secondary} disabled={loading} onClick={onMore}>Cargar más</button>
          </div>
        )}
      </div>
    </section>
  );
}
