import { t, viewName } from "./i18n";
import { useId, useState } from "react";
import { Archive, AtSign, BellOff, CalendarDays, ChevronRight, ClockArrowUp, Tag, FileText, Flag, Inbox, Info, type LucideIcon, Mail, OctagonAlert, PanelLeftClose, Paperclip, Send, Star, Trash2 } from "lucide-react";
import type { AccountBoxes, View } from "./api";
import { IconButton, btn } from "./components/ui";

interface Props {
  views: View[];
  accounts: AccountBoxes[];
  /** How many messages wait to be sent. */
  outbox: number;
  current: string;
  onSelect: (id: string) => void;
  onCollapse: () => void;
}

export const icons: Record<string, LucideIcon> = {
  inbox: Inbox,
  unread: Mail, sent: Send, drafts: FileText, archive: Archive, trash: Trash2, spam: OctagonAlert, important: Flag, starred: Star,
  me: AtSign, attachments: Paperclip, today: CalendarDays, muted: BellOff,
};

const row = "flex h-[30px] shrink-0 items-center gap-2 rounded-full px-3 text-left text-muted-foreground hover:bg-accent/50 aria-[current=page]:bg-accent aria-[current=page]:text-foreground";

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
      <button className="flex h-[28px] w-full items-center gap-1.5 rounded-full px-3 text-left text-xs font-medium text-subtle-foreground hover:bg-accent/50" aria-expanded={!folded} aria-controls={region} onClick={toggle} title={account.email}>
        <ChevronRight size={12} aria-hidden className={`shrink-0 transition-transform duration-200 motion-reduce:transition-none ${folded ? "" : "rotate-90"}`} />
        <span className="min-w-0 flex-1 truncate">{account.email}</span>
      </button>
      <div className={`grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none ${folded ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}>
        <div id={region} className="flex min-h-0 flex-col gap-px overflow-hidden" inert={folded}>
          {account.boxes.map((b) => {
            const Icon = (b.role && icons[b.role]) || Tag;
            return (
              <button key={b.id} title={viewName(b)} className={row} aria-current={b.id === current ? "page" : undefined} onClick={() => onSelect(b.id)}>
                <Icon {...icon} className="shrink-0" />
                <span className="min-w-0 flex-1 truncate">{viewName(b)}</span>
                {b.unread > 0 && <span className="text-xs tabular-nums text-subtle-foreground">{b.unread}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function Sidebar({ views, accounts, outbox, current, onSelect, onCollapse }: Props) {
  const icon = { size: 16, strokeWidth: 1.7, "aria-hidden": true } as const;
  return (
    <nav className="flex min-h-0 flex-col border-r border-border bg-sidebar px-2 pb-2 pt-2.5" aria-label={t("Bandejas")}>
      <div data-tauri-drag-region className="flex h-[42px] shrink-0 justify-end">
        <IconButton label={t("Ocultar la barra lateral (Ctrl B)")} className={btn.round} onClick={onCollapse}><PanelLeftClose {...icon} /></IconButton>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto">
        {views.map((v) => {
          const Icon = icons[v.id] ?? Inbox;
          return (
            <button
              key={v.id}
              title={viewName(v)}
              className={row}
              aria-current={v.id === current ? "page" : undefined}
              onClick={() => onSelect(v.id)}
            >
              <Icon {...icon} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate">{viewName(v)}</span>
              {v.unread > 0 && <span className="text-xs tabular-nums text-subtle-foreground">{v.unread}</span>}
            </button>
          );
        })}
        {outbox > 0 && (
          <button title={t("Bandeja de salida")} className={row} aria-current={current === "outbox" ? "page" : undefined} onClick={() => onSelect("outbox")}>
            <ClockArrowUp {...icon} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{t("Bandeja de salida")}</span>
            <span className="text-xs tabular-nums text-subtle-foreground">{outbox}</span>
          </button>
        )}
        {/* The inbox of an account may be above too: only one of them is marked. */}
        {accounts.map((a) => <Group key={a.email} account={a} current={views.some((v) => v.id === current) ? "" : current} onSelect={onSelect} />)}
      </div>
      {/* Only with the dev server: a build leaves it out. */}
      {import.meta.env.DEV && (
        <p className="mx-1 mt-1 flex shrink-0 items-center gap-2.5 rounded-xl bg-muted px-3 py-2.5 text-xs font-medium">
          <Info size={14} aria-hidden className="shrink-0 text-subtle-foreground" />
          {t("Modo desarrollo")}
        </p>
      )}
    </nav>
  );
}
