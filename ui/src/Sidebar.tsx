import { useEffect, useId, useState } from "react";
import { Archive, ChevronRight, ClockArrowUp, Tag, X, FileText, Flag, Inbox, Info, type LucideIcon, Mail, OctagonAlert, PanelLeftClose, RefreshCw, Send, Square, Star, Trash2 } from "lucide-react";
import type { AccountBoxes, View } from "./api";
import { IconButton } from "./components/ui";
import { ago } from "./format";

interface Props {
  views: View[];
  accounts: AccountBoxes[];
  /** How many messages wait to be sent. */
  outbox: number;
  current: string;
  onSelect: (id: string) => void;
  hasAccounts: boolean;
  /** What is running, if anything. "download" is the sync that follows a sign-in. */
  busy: "sync" | "login" | "download" | "remove" | null;
  /** How the last sync ended, if not well. */
  syncEnd: "failed" | "stopped" | null;
  /** When the last good sync ended, in milliseconds. */
  syncedAt: number | null;
  onSync: () => void;
  onCancelLogin: () => void;
  onStopSync: () => void;
  onCollapse: () => void;
}

export const icons: Record<string, LucideIcon> = {
  inbox: Inbox,
  unread: Mail, sent: Send, drafts: FileText, archive: Archive, trash: Trash2, spam: OctagonAlert, important: Flag, starred: Star,
};
// Mailboxes of one account have the same names as the unified views.
const boxIcons: Record<string, LucideIcon> = {
  Enviados: Send, Borradores: FileText, Archivados: Archive, Papelera: Trash2, Spam: OctagonAlert,
};

const row = "flex h-[30px] shrink-0 items-center gap-2 rounded-full px-3 text-left text-muted-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-foreground";

function Group({ account, current, onSelect }: { account: AccountBoxes; current: string; onSelect: (id: string) => void }) {
  const key = `sidebarFold:${account.email}`;
  const region = useId();
  const [folded, setFolded] = useState(() => localStorage.getItem(key) === "1");
  const toggle = () => {
    localStorage.setItem(key, folded ? "0" : "1");
    setFolded(!folded);
  };
  const icon = { size: 16, strokeWidth: 1.7, "aria-hidden": true } as const;
  return (
    <div className="shrink-0">
      <button className="flex h-[28px] w-full items-center gap-1.5 rounded-full px-3 text-left text-xs font-medium text-subtle-foreground hover:bg-muted" aria-expanded={!folded} aria-controls={region} onClick={toggle} title={account.email}>
        <ChevronRight size={12} aria-hidden className={`shrink-0 transition-transform duration-200 motion-reduce:transition-none ${folded ? "" : "rotate-90"}`} />
        <span className="min-w-0 flex-1 truncate">{account.email}</span>
      </button>
      <div className={`grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none ${folded ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}>
        <div id={region} className="flex min-h-0 flex-col gap-px overflow-hidden" inert={folded}>
          {account.boxes.map((b) => {
            const Icon = b.name === "Bandeja de entrada" ? Inbox : (boxIcons[b.name] ?? Tag);
            return (
              <button key={b.id} title={b.name} className={row} aria-current={b.id === current ? "page" : undefined} onClick={() => onSelect(b.id)}>
                <Icon {...icon} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">{b.name}</span>
                {b.unread > 0 && <span className="text-xs tabular-nums text-subtle-foreground">{b.unread}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const status = { sync: "Sincronizando…", login: "Esperando al navegador…", download: "Descargando correo…", remove: "Cerrando sesión…" };

const ended = { failed: "No se pudo sincronizar", stopped: "Sincronización parada" };

function Synced({ at }: { at: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  return `Sincronizado ${ago(at)}`;
}

export function Sidebar({ views, accounts, outbox, current, onSelect, hasAccounts, busy, syncEnd, syncedAt, onSync, onCancelLogin, onStopSync, onCollapse }: Props) {
  const icon = { size: 16, strokeWidth: 1.7, "aria-hidden": true } as const;
  return (
    <nav className="flex min-h-0 flex-col border-r border-border px-2 pt-2.5" aria-label="Bandejas">
      <div data-tauri-drag-region className="flex h-[42px] shrink-0 justify-end">
        <IconButton label="Ocultar la barra lateral (Ctrl B)" onClick={onCollapse}><PanelLeftClose {...icon} /></IconButton>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto">
        {views.map((v) => {
          const Icon = icons[v.id];
          return (
            <button
              key={v.id}
              title={v.name}
              className={row}
              aria-current={v.id === current ? "page" : undefined}
              onClick={() => onSelect(v.id)}
            >
              <Icon {...icon} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">{v.name}</span>
              {v.unread > 0 && <span className="text-xs tabular-nums text-subtle-foreground">{v.unread}</span>}
            </button>
          );
        })}
        {outbox > 0 && (
          <button title="Bandeja de salida" className={row} aria-current={current === "outbox" ? "page" : undefined} onClick={() => onSelect("outbox")}>
            <ClockArrowUp {...icon} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">Bandeja de salida</span>
            <span className="text-xs tabular-nums text-subtle-foreground">{outbox}</span>
          </button>
        )}
        {accounts.map((a) => <Group key={a.email} account={a} current={current} onSelect={onSelect} />)}
      </div>
      {/* Only with the dev server: a build leaves it out. */}
      {import.meta.env.DEV && (
        <div className="mx-1 mb-2 mt-1 flex shrink-0 gap-2.5 rounded-xl bg-muted px-3 py-2.5 text-xs">
          <Info size={14} aria-hidden className="mt-px shrink-0 text-subtle-foreground" />
          <div className="min-w-0">
            <p className="font-medium">Modo desarrollo</p>
            <p className="mt-0.5 text-muted-foreground">No es la app instalada.</p>
          </div>
        </div>
      )}
      {(hasAccounts || busy !== null) && (
        <div className="flex items-center justify-between gap-1.5 border-t border-border py-2 pl-3 pr-1 text-xs text-subtle-foreground">
          <span className="min-w-0 flex-1 truncate">
            <span role="status">{busy ? status[busy] : syncEnd ? ended[syncEnd] : ""}</span>
            {/* Out of the live region: it changes every minute. */}
            {!busy && !syncEnd && syncedAt !== null && <Synced at={syncedAt} />}
          </span>
          {(busy === "sync" || busy === "download") && (
            <IconButton label="Parar la sincronización" onClick={onStopSync}><Square size={12} aria-hidden /></IconButton>
          )}
          {busy === "login" ? (
            <IconButton label="Cancelar el inicio de sesión" onClick={onCancelLogin}><X size={14} aria-hidden /></IconButton>
          ) : (
            <IconButton label="Sincronizar" disabled={busy !== null} onClick={onSync}>
              <RefreshCw size={14} strokeWidth={1.8} aria-hidden className={busy ? "motion-safe:animate-spin" : undefined} />
            </IconButton>
          )}
        </div>
      )}
    </nav>
  );
}
