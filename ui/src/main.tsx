import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Thread, type View, api } from "./api";
import { Sidebar } from "./Sidebar";
import { ThreadList } from "./ThreadList";
import "./styles.css";

function App() {
  const [views, setViews] = useState<View[]>([]);
  const [view, setView] = useState("inbox");
  const [pinned, setPinned] = useState<Thread[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.views().then(setViews).catch((e) => setError(String(e)));
  }, []);

  // Loads a page of the current view; the first one replaces the list.
  const load = useCallback(
    (offset: number) => {
      setLoading(true);
      api
        .threads(view, offset)
        .then((page) => {
          setError(null);
          setPinned((p) => (offset === 0 ? page.pinned : p));
          setThreads((t) => (offset === 0 ? page.threads : [...t, ...page.threads]));
          setMore(page.more);
        })
        .catch((e) => setError(String(e)))
        .finally(() => setLoading(false));
    },
    [view],
  );

  useEffect(() => load(0), [load]);

  const title = views.find((v) => v.id === view)?.name ?? "";

  return (
    <div className="app">
      <Sidebar views={views} current={view} onSelect={setView} />
      <ThreadList
        title={title}
        pinned={pinned}
        threads={threads}
        more={more}
        loading={loading}
        onMore={() => load(threads.length)}
      />
      <main className="reader">
        {error ? <p role="alert">{error}</p> : <p className="hint">Ninguna conversación abierta</p>}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
