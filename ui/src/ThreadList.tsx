import type { Thread } from "./api";
import { shortDate } from "./format";

interface Props {
  title: string;
  pinned: Thread[];
  threads: Thread[];
  more: boolean;
  loading: boolean;
  onMore: () => void;
}

function Row({ t }: { t: Thread }) {
  return (
    <li className="thread" data-unread={t.unread > 0}>
      <div className="line">
        <span className="from">{t.from}</span>
        {t.messages > 1 && <span className="n">{t.messages}</span>}
        <time>{shortDate(t.date)}</time>
      </div>
      <div className="subject">{t.starred ? "★ " : ""}{t.subject}</div>
      <div className="snippet">{t.snippet}</div>
    </li>
  );
}

export function ThreadList({ title, pinned, threads, more, loading, onMore }: Props) {
  const empty = !loading && pinned.length === 0 && threads.length === 0;
  return (
    <section className="list" aria-label={title}>
      <header>
        <h2>{title}</h2>
      </header>
      <ul>
        {pinned.length > 0 && <li className="section">Fijadas</li>}
        {pinned.map((t) => <Row key={`${t.account}/${t.id}`} t={t} />)}
        {pinned.length > 0 && threads.length > 0 && <li className="section">Resto</li>}
        {threads.map((t) => <Row key={`${t.account}/${t.id}`} t={t} />)}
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
