import { Archive, X, FileText, Flag, Inbox, type LucideIcon, Mail, PanelLeftClose, RefreshCw, Send, Settings, SlidersHorizontal, Star, Trash2, TriangleAlert } from "lucide-react";
import type { View } from "./api";
import { IconButton } from "./components/ui";

interface Props {
  views: View[];
  current: string;
  onSelect: (id: string) => void;
  hasAccounts: boolean;
  /** What is running, if anything. "download" is the sync that follows a sign-in. */
  busy: "sync" | "login" | "download" | null;
  onSync: () => void;
  onCancelLogin: () => void;
  onSettings: () => void;
  onCollapse: () => void;
  onOrganize: () => void;
}

const icons: Record<string, LucideIcon> = {
  unread: Mail, sent: Send, drafts: FileText, archive: Archive, trash: Trash2, spam: TriangleAlert, important: Flag, starred: Star,
};

const status = { sync: "Sincronizando…", login: "Esperando al navegador…", download: "Descargando correo…" };

export function Sidebar({ views, current, onSelect, hasAccounts, busy, onSync, onCancelLogin, onSettings, onOrganize, onCollapse }: Props) {
  const icon = { size: 16, strokeWidth: 1.7, "aria-hidden": true } as const;
  return (
    <nav className="flex min-h-0 flex-col border-r border-border px-2 pt-2.5" aria-label="Bandejas">
      <div data-tauri-drag-region className="flex h-[42px] shrink-0 justify-end gap-0.5">
        <IconButton label="Ocultar la barra lateral (Ctrl B)" onClick={onCollapse}><PanelLeftClose {...icon} /></IconButton>
        <span data-tauri-drag-region className="flex-1" />
        <IconButton label="Organizar bandejas" onClick={onOrganize}><SlidersHorizontal {...icon} /></IconButton>
        <IconButton label="Ajustes" onClick={onSettings}><Settings {...icon} /></IconButton>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto">
        {views.map((v) => {
          const Icon = icons[v.id] ?? Inbox;
          return (
            <button
              key={v.id}
              title={v.name}
              className="flex h-[30px] shrink-0 items-center gap-2 rounded-full px-3 text-left text-muted-foreground hover:bg-muted aria-[current=page]:bg-accent aria-[current=page]:text-foreground"
              aria-current={v.id === current ? "page" : undefined}
              onClick={() => onSelect(v.id)}
            >
              <Icon {...icon} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">{v.name}</span>
              {v.unread > 0 && <span className="text-xs tabular-nums text-subtle-foreground">{v.unread}</span>}
            </button>
          );
        })}
      </div>
      {(hasAccounts || busy !== null) && (
        <div className="flex items-center justify-between gap-1.5 border-t border-border py-2 pl-3 pr-1 text-xs text-subtle-foreground">
          <span role="status" className="min-w-0 truncate">{busy ? status[busy] : ""}</span>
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
