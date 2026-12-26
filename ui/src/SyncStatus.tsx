import { useEffect, useRef, useState } from "react";
import { RefreshCw, Square } from "lucide-react";
import { IconButton } from "./components/ui";
import { shortDate } from "./format";
import { type Text, t } from "./i18n";

/** What is running, if anything. "download" is the sync that follows a sign-in. */
export type Busy = "sync" | "login" | "download" | "remove" | null;

export interface SyncState {
  busy: Busy;
  /** The server has answered the sync. */
  connected: boolean;
  /** How the last sync ended, if not well. */
  syncEnd: "failed" | "stopped" | null;
  /** When the last good sync ended, in milliseconds. */
  syncedAt: number | null;
  onStop: () => void;
}

const running = { sync: "Buscando correo…", login: "Esperando al navegador…", download: "Descargando correo…", remove: "Cerrando sesión…" } as const;
const ended = { failed: "No se pudo sincronizar", stopped: "Sincronización parada" } as const;

/** How long the result of a sync stays. */
const SHOWN = 4000;
/** Each text stays at least this long, or a quick sync could not be read. */
const READABLE = 700;
/** Two automatic syncs: until then, the last one was "now". */
const RECENT = 120_000;

const line = "col-start-1 row-start-1 truncate transition-[opacity,translate] duration-200";

/** "Sync", with when the last one ended. It says what is running, and how a sync ended if not well. */
export function SyncRow({ busy, connected, syncEnd, syncedAt, onStop, onSync, className }: SyncState & { onSync: (() => void) | null; className: string }) {
  // An object, so the same result twice starts the time again.
  const [result, setResult] = useState<{ text: Text } | null>(null);
  useEffect(() => { if (syncEnd) setResult({ text: ended[syncEnd] }); }, [syncEnd]);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), SHOWN);
    return () => clearTimeout(timer);
  }, [result]);
  const syncing = busy === "sync" || busy === "download";
  const now: Text | null = syncing && !connected ? "Conectando…" : busy ? running[busy] : (result?.text ?? null);

  const [text, setText] = useState<Text | null>(null);
  const pending = useRef<(Text | null)[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const next = () => {
      timer.current = undefined;
      if (pending.current.length === 0) return;
      setText(pending.current.shift()!);
      timer.current = setTimeout(next, READABLE);
    };
    // The result of a sync comes a moment after its end: the count does not show in between.
    if (pending.current.at(-1) === null) pending.current.pop();
    pending.current.push(now);
    if (timer.current === undefined) timer.current = setTimeout(next, now === null ? 50 : 0);
  }, [now]);
  useEffect(() => () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  }, []);

  // The time of the last sync ages even when no other one ends well.
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  // It keeps its words while it leaves.
  const last = useRef<Text | null>(null);
  if (text) last.current = text;
  // Read out only what does not happen every minute.
  const aloud = text && text !== "Conectando…" && text !== running.sync ? t(text) : "";
  return (
    <div className="relative grid">
      <button type="button" aria-label={t("Sincronizar")} className={`${className} ${syncing ? "pr-9!" : "disabled:opacity-45"}`} disabled={!onSync} onClick={() => onSync?.()}>
        <RefreshCw size={16} strokeWidth={1.7} aria-hidden className="shrink-0" />
        <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] overflow-hidden">
          <span className={`${line} ${text ? "-translate-y-full opacity-0" : ""}`}>{t("Sincronizar")}</span>
          <span aria-hidden className={`${line} ${text ? "" : "translate-y-full opacity-0"}`}>{last.current && t(last.current)}</span>
        </span>
        {!text && !syncing && syncedAt !== null && <span className="shrink-0 text-xs tabular-nums text-subtle-foreground">{Date.now() - syncedAt < RECENT ? t("ahora") : shortDate(syncedAt / 1000)}</span>}
      </button>
      {syncing && (
        <IconButton label={t("Parar la sincronización")} className="absolute right-2 top-1 grid size-[22px] place-items-center rounded-full bg-primary/6 hover:bg-primary/14" onClick={onStop}><Square size={10} aria-hidden className="fill-current" /></IconButton>
      )}
      <span role="status" className="sr-only">{aloud}</span>
    </div>
  );
}
