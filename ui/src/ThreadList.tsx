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
}

function Row({ t, selected, onOpen }: { t: Thread; selected: boolean; onOpen: () => void }) {
  return (
    <li className="thread" data-unread={t.unread > 0} data-selected={selected}>
      <button className="row" onClick={onOpen}>
      <span className="line">
        <span className="from">{t.from}</span>
        {t.messages > 1 && <span className="n">{t.messages}</span>}
        <time>{shortDate(t.date)}</time>
      </span>
      <span className="subject">{t.starred ? "★ " : ""}{t.subject}</span>
      <span className="snippet">{t.snippet}</span>
      </button>
    </li>
  );
}

export function ThreadList(props: Props) {
  const { title, open, onOpen, pinned, threads, more, loading, onMore } = props;
  const row = (t: Thread) => (
    <Row
      key={`${t.account}/${t.id}`}
      t={t}
      selected={open?.account === t.account && open.id === t.id}
      onOpen={() =>
        onOpen({ account: t.account, id: t.id, message: t.message, pinned: pinned.includes(t), starred: t.starred })
      }
    />
  );
  const empty = !loading && pinned.length === 0 && threads.length === 0;
  return (
    <section className="list" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <form role="search" onSubmit={(e) => { e.preventDefault(); props.onSubmit(); }}>
          <input
            type="search"
            aria-label="Buscar correo"
            placeholder="Buscar"
            maxLength={500}
            value={props.query}
            onChange={(e) => props.onQuery(e.target.value)}
          />
        </form>
        {props.notice && <p role="status" className="notice">{props.notice}</p>}
      </header>
      <ul>
        {pinned.length > 0 && <li className="section">Fijadas</li>}
        {pinned.map(row)}
        {pinned.length > 0 && threads.length > 0 && <li className="section">Resto</li>}
        {threads.map(row)}
      </ul>
      {empty && <p className="hint">No hay conversaciones.</p>}
      {more && (
        <button className="more" disabled={loading} onClick={onMore}>
          Cargar más
        </button>
      )}
    </section>
  );
}
