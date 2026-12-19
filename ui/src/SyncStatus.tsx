import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Text, t } from "./i18n";

/** What is running, if anything. "download" is the sync that follows a sign-in. */
export type Busy = "sync" | "login" | "download" | "remove" | null;

interface Props {
  busy: Busy;
  /** How the last sync ended, if not well. */
  syncEnd: "failed" | "stopped" | null;
  /** When the last good sync ended, in milliseconds. */
  syncedAt: number | null;
  /** What is shown the rest of the time. */
  children: ReactNode;
}

const running = { sync: "Sincronizando…", login: "Esperando al navegador…", download: "Descargando correo…", remove: "Cerrando sesión…" } as const;
const ended = { failed: "No se pudo sincronizar", stopped: "Sincronización parada" } as const;

/** How long the result of a sync stays. */
const SHOWN = 4000;
/** An automatic sync shorter than this only shows how it ended. */
const SLOW = 1000;

const line = "col-start-1 row-start-1 truncate transition-[opacity,translate] duration-200";

/** Takes the place of `children` while something runs and for a moment after each sync. */
export function SyncStatus({ busy, syncEnd, syncedAt, children }: Props) {
  // An object, so the same result twice starts the time again.
  const [result, setResult] = useState<{ text: Text } | null>(null);
  useEffect(() => { if (syncedAt !== null) setResult({ text: "Sincronizado ahora" }); }, [syncedAt]);
  useEffect(() => { if (syncEnd) setResult({ text: ended[syncEnd] }); }, [syncEnd]);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), SHOWN);
    return () => clearTimeout(timer);
  }, [result]);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (busy !== "sync") return;
    const timer = setTimeout(() => setSlow(true), SLOW);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [busy]);

  const text: Text | null = busy && (busy !== "sync" || slow) ? running[busy] : (result?.text ?? null);
  // It keeps its words while it leaves.
  const last = useRef<Text | null>(null);
  if (text) last.current = text;
  // Read out only what does not happen every minute.
  const aloud = text && text !== running.sync && text !== "Sincronizado ahora" ? t(text) : "";
  return (
    <div data-tauri-drag-region className="mt-1 grid grid-cols-[minmax(0,1fr)] overflow-hidden text-xs tabular-nums text-subtle-foreground">
      <p data-tauri-drag-region className={`${line} ${text ? "-translate-y-full opacity-0" : ""}`}>{children}</p>
      <p data-tauri-drag-region aria-hidden className={`${line} ${text ? "" : "translate-y-full opacity-0"}`}>{last.current && t(last.current)}</p>
      <span role="status" className="sr-only">{aloud}</span>
    </div>
  );
}
