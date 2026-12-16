import { useState } from "react";
import { Archive, FileText, Flag, Inbox, type LucideIcon, Mail, RefreshCw, Send, Star, Trash2, TriangleAlert } from "lucide-react";
import type { View } from "./api";
import { btn } from "./components/ui";

interface Props {
  views: View[];
  current: string;
  onSelect: (id: string) => void;
  accounts: string[];
  /** What is running, if anything. "download" is the sync that follows a sign-in. */
  busy: "sync" | "login" | "download" | null;
  onSync: () => void;
  onAddAccount: () => void;
  onCancelLogin: () => void;
  onRemoveAccount: (email: string) => void;
}

const icons: Record<string, LucideIcon> = {
  unread: Mail, sent: Send, drafts: FileText, archive: Archive, trash: Trash2, spam: TriangleAlert, important: Flag, starred: Star,
};

export function Sidebar({ views, current, onSelect, accounts, busy, onSync, onAddAccount, onCancelLogin, onRemoveAccount }: Props) {
  // The account whose removal is waiting for a second click.
  const [removing, setRemoving] = useState<string | null>(null);
  const small = `${btn.ghost} h-7 justify-start px-2 text-xs`;
  return (
    <nav className="flex min-h-0 flex-col border-r border-border px-2 pt-[52px]" aria-label="Bandejas">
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
              <Icon size={16} strokeWidth={1.7} className="shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{v.name}</span>
              {v.unread > 0 && <span className="text-xs tabular-nums text-subtle-foreground">{v.unread}</span>}
            </button>
          );
        })}
      </div>
      <div className="flex flex-col gap-1 border-t border-border py-2.5 text-xs text-subtle-foreground">
        {accounts.map((a) => (
          <div key={a} className="flex flex-col">
            <span className="truncate px-2" title={a}>{a}</span>
            {removing === a ? (
              <>
                <p className="px-2 py-1">Se borran de este equipo la sesión y el correo descargado. En Gmail no cambia nada.</p>
                <button className={`${small} text-destructive`} onClick={() => { setRemoving(null); onRemoveAccount(a); }}>Quitar cuenta</button>
                <button className={small} onClick={() => setRemoving(null)}>Cancelar</button>
              </>
            ) : (
              <button className={small} disabled={busy !== null} onClick={() => setRemoving(a)}>Cerrar sesión</button>
            )}
          </div>
        ))}
        {accounts.length > 0 && (
          <button className={small} disabled={busy !== null} onClick={onSync}>
            <RefreshCw size={14} aria-hidden className={busy === "sync" ? "motion-safe:animate-spin" : undefined} />
            {busy === "sync" ? "Sincronizando…" : "Sincronizar"}
          </button>
        )}
        <button className={small} disabled={busy !== null} onClick={onAddAccount}>
          {busy === "login" ? "Esperando al navegador…" : "Añadir cuenta de Gmail"}
        </button>
        {busy === "download" && (
          <span role="status" className="px-2">Descargando correo… Puedes ir leyendo lo que llega.</span>
        )}
        {busy === "login" && <button className={small} onClick={onCancelLogin}>Cancelar</button>}
      </div>
    </nav>
  );
}
