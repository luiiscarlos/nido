import { t, viewName } from "./i18n";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Archive, AtSign, BellOff, CalendarDays, Check, ChevronRight, ClockArrowUp, FileText, Flag, GripVertical, Inbox, Info, type LucideIcon, Mail, OctagonAlert, Palette, PanelLeftClose, Paperclip, PenLine, Plus, RefreshCw, Send, Settings, Square, Star, Trash2 } from "lucide-react";
import type { AccountBoxes, UnifiedView } from "./api";
import { LabelColors, LabelName } from "./LabelMenu";
import { Confirm, IconButton, LabelIcon, RightClick, btn } from "./components/ui";
import { slide } from "./components/frame";

interface Props {
  /** All of them, also the hidden ones. */
  views: UnifiedView[];
  hidden: string[];
  accounts: AccountBoxes[];
  /** How many messages wait to be sent. */
  outbox: number;
  current: string;
  onSelect: (id: string) => void;
  /** Paints the label of a view. */
  onPaint: (id: string, color: string) => Promise<void>;
  onRename: (id: string, name: string) => Promise<void>;
  /** Deletes the label of a view, not its messages. */
  onDelete: (id: string) => Promise<void>;
  /** Makes a label in an account. */
  onCreate: (account: string, name: string) => Promise<void>;
  onCollapse: () => void;
  /** The views and the accounts in their new order, and the views left out. */
  onOrganize: (order: string[], hidden: string[], accounts: string[]) => void;
  /** `null`: not now. */
  onSync: (() => void) | null;
  /** `null`: no sync is running. */
  onStopSync: (() => void) | null;
  onSettings: () => void;
}

export const icons: Record<string, LucideIcon> = {
  inbox: Inbox,
  unread: Mail, sent: Send, drafts: FileText, archive: Archive, trash: Trash2, spam: OctagonAlert, flagged: Flag, starred: Star,
  me: AtSign, attachments: Paperclip, today: CalendarDays, muted: BellOff,
};

const icon = { size: 16, strokeWidth: 1.7, "aria-hidden": true } as const;
const row = "flex h-[30px] min-w-0 shrink-0 items-center gap-2 rounded-full px-3 text-left text-muted-foreground hover:bg-accent/50 aria-[current=page]:bg-accent aria-[current=page]:text-foreground disabled:pointer-events-none";

/** Grows from nothing and shrinks to nothing, to the side. Out of reach while it is not shown. */
function Side({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <span inert={!show} className={`grid shrink-0 transition-[grid-template-columns,opacity] ${slide} ${show ? "grid-cols-[1fr]" : "grid-cols-[0fr] opacity-0"}`}>
      <span className="flex min-w-0 items-center overflow-hidden [&>button]:shrink-0 [&>button]:-outline-offset-2">{children}</span>
    </span>
  );
}

/** Reorders a list of rows of the same height, by dragging a grip or with the arrow keys on it. */
function useOrder(ids: string[], nameOf: (id: string) => string, onMove: (ids: string[], said: string) => void) {
  const list = useRef<HTMLUListElement>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const move = (id: string, to: number) => {
    const from = ids.indexOf(id);
    const at = Math.max(0, Math.min(ids.length - 1, to));
    if (from < 0 || from === at) return;
    const next = ids.filter((x) => x !== id);
    next.splice(at, 0, id);
    onMove(next, t("{name}, posición {at} de {all}", { name: nameOf(id), at: at + 1, all: ids.length }));
    // The row that was there is where this one lands: keep it in sight.
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  };
  return {
    dragged,
    // The list holds the pointer: the row itself moves in the document, which would let go of it.
    list: {
      ref: list,
      onPointerMove: (e: React.PointerEvent) => {
        if (dragged === null || !list.current) return;
        const { top, height } = list.current.children[0].getBoundingClientRect();
        move(dragged, Math.floor((e.clientY - top) / height));
      },
      onLostPointerCapture: () => setDragged(null),
    },
    grip: (id: string) => (
      <IconButton
        label={t("Arrastrar para reordenar")}
        aria-label={t("Mover {name} (flechas arriba y abajo)", { name: nameOf(id) })}
        className="grid h-7 w-6 cursor-grab touch-none place-items-center text-subtle-foreground hover:text-foreground active:cursor-grabbing"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          list.current?.setPointerCapture(e.pointerId);
          setDragged(id);
        }}
        onKeyDown={(e) => {
          const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
          if (!step) return;
          e.preventDefault();
          move(id, ids.indexOf(id) + step);
        }}
      >
        <GripVertical size={14} aria-hidden />
      </IconButton>
    ),
  };
}

const Count = ({ n }: { n: number }) => (n > 0 ? <span className="text-xs tabular-nums text-subtle-foreground">{n}</span> : null);

function Group({ account, current, editing, grip, onSelect, onPaint, onRename, onDelete, onCreate }: { account: AccountBoxes; current: string; /** Folded meanwhile, and as it was after. */ editing: boolean; grip: ReactNode; } & Pick<Props, "onSelect" | "onPaint" | "onRename" | "onDelete" | "onCreate">) {
  const key = `sidebarFold:${account.email}`;
  const region = useId();
  // The label being changed, and its row; without `id`, a new one.
  const [change, setChange] = useState<{ how: "paint" | "rename" | "delete" | "create"; id?: string; at: HTMLElement } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const rows = useRef(new Map<string, HTMLElement>());
  const label = account.boxes.find((b) => b.id === change?.id);
  const done = () => { setChange(null); setFailed(null); };
  const [closed, setClosed] = useState(() => localStorage.getItem(key) === "1");
  const folded = closed || editing;
  const toggle = () => {
    localStorage.setItem(key, closed ? "0" : "1");
    setClosed(!closed);
  };
  return (
    <>
      <div className="flex items-center">
        <button className="flex h-[28px] min-w-0 flex-1 items-center gap-1.5 rounded-full px-3 text-left text-xs font-medium text-subtle-foreground hover:text-foreground disabled:pointer-events-none" disabled={editing} aria-expanded={!folded} aria-controls={region} onClick={toggle} title={account.email}>
          <span className="min-w-0 flex-1 truncate">{account.email}</span>
          <ChevronRight size={12} aria-hidden className={`shrink-0 transition-transform duration-200 motion-reduce:transition-none ${folded ? "" : "rotate-90"}`} />
        </button>
        <Side show={editing}>
          {account.colors.length > 0 && (
            <IconButton label={t("Crear etiqueta")} aria-label={t("Crear una etiqueta en {name}", { name: account.email })} className="grid size-7 place-items-center rounded-full text-subtle-foreground hover:bg-accent hover:text-foreground" onClick={(e) => setChange({ how: "create", at: e.currentTarget })}><Plus size={14} aria-hidden /></IconButton>
          )}
          {grip}
        </Side>
      </div>
      <div className={`grid transition-[grid-template-rows] ${slide} ${folded ? "grid-rows-[0fr]" : "grid-rows-[1fr]"}`}>
        <div id={region} className="flex min-h-0 flex-col gap-px overflow-hidden" inert={folded}>
          {account.boxes.map((b) => {
            const Icon = b.role && icons[b.role];
            const button = (
              <button key={b.id} ref={(el) => { if (el) rows.current.set(b.id, el); else rows.current.delete(b.id); }} title={viewName(b)} className={row} aria-current={b.id === current ? "page" : undefined} onClick={() => onSelect(b.id)}>
                {Icon ? <Icon {...icon} className="shrink-0" /> : <LabelIcon {...icon} color={b.color ?? undefined} className="shrink-0" />}
                <span className="min-w-0 flex-1 truncate">{viewName(b)}</span>
                <Count n={b.unread} />
              </button>
            );
            if (b.role || account.colors.length === 0) return button;
            return (
              <RightClick key={b.id} disabled={false} groups={() => {
                const start = (how: "paint" | "rename" | "delete") => ({ opens: true, select: () => setChange({ how, id: b.id, at: rows.current.get(b.id)! }) });
                return [
                  [{ label: t("Cambiar el color…"), Icon: Palette, ...start("paint") }, { label: t("Renombrar…"), Icon: PenLine, ...start("rename") }],
                  [{ label: t("Eliminar…"), Icon: Trash2, ...start("delete") }],
                ];
              }}>
                {button}
              </RightClick>
            );
          })}
        </div>
      </div>
      {change?.how === "create" && <LabelName at={change.at} title={t("Crear etiqueta")} action={t("Crear etiqueta")} onSave={(name) => onCreate(account.id, name)} onClose={done} />}
      {change && label && change.how === "paint" && <LabelColors at={change.at} name={viewName(label)} colors={account.colors} color={label.color} onPick={(color) => onPaint(label.id, color)} onClose={done} />}
      {change && label && change.how === "rename" && <LabelName at={change.at} title={t("Renombrar")} name={viewName(label)} action={t("Renombrar")} onSave={(name) => onRename(label.id, name)} onClose={done} />}
      {label && change?.how === "delete" && (
        <Confirm
          title={t("¿Eliminar la etiqueta «{name}»?", { name: viewName(label) })}
          action={t("Eliminar")}
          destructive
          onClose={done}
          onConfirm={() => {
            if (deleting) return;
            setDeleting(true);
            setFailed(null);
            onDelete(label.id).then(done, (e) => setFailed(String(e))).finally(() => setDeleting(false));
          }}
        >
          {t("Se elimina también de la cuenta. Sus correos no se borran: solo pierden la etiqueta.")}
          {failed && <p role="alert" className="mt-2 text-foreground">{failed}</p>}
        </Confirm>
      )}
    </>
  );
}

export function Sidebar({ views, hidden, accounts, outbox, current, onSelect, onPaint, onRename, onDelete, onCreate, onCollapse, onOrganize, onSync, onStopSync, onSettings }: Props) {
  // Which views show and in which order, and the order of the accounts. Nothing is kept until it is done.
  const [edit, setEdit] = useState<{ order: string[]; off: string[]; accounts: string[] } | null>(null);
  const [said, setSaid] = useState("");
  const editing = edit !== null;
  const inOrder = <T,>(all: T[], ids: string[] | undefined, idOf: (x: T) => string) => {
    if (!ids) return all;
    const at = (x: T) => (ids.includes(idOf(x)) ? ids.indexOf(idOf(x)) : ids.length);
    return [...all].sort((a, b) => at(a) - at(b));
  };
  const shown = inOrder(views, edit?.order, (v) => v.id);
  const groups = inOrder(accounts, edit?.accounts, (a) => a.email);
  const off = edit?.off ?? hidden;
  const byView = useOrder(shown.map((v) => v.id), (id) => viewName(views.find((v) => v.id === id) ?? { id }), (order, words) => {
    setEdit((e) => e && { ...e, order });
    setSaid(words);
  });
  const byAccount = useOrder(groups.map((a) => a.email), (email) => email, (emails, words) => {
    setEdit((e) => e && { ...e, accounts: emails });
    setSaid(words);
  });
  const done = () => {
    if (edit) onOrganize(shown.map((v) => v.id), edit.off, groups.map((a) => a.email));
    setEdit(null);
  };
  const reset = () => {
    setEdit({
      order: [...views].sort((a, b) => a.rank - b.rank).map((v) => v.id),
      off: views.filter((v) => !v.usual).map((v) => v.id),
      accounts: accounts.map((a) => a.email).sort(),
    });
    setSaid(t("Bandejas y orden predeterminados"));
  };
  // The button that was pressed gives way to the other one: the focus goes with it.
  const start = useRef<HTMLButtonElement>(null);
  const finish = useRef<HTMLButtonElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    (editing ? finish : start).current?.focus({ preventScroll: true });
  }, [editing]);
  const visible = views.some((v) => v.id === current && !hidden.includes(v.id));
  return (
    <nav
      className="flex min-h-0 flex-col border-r border-border bg-sidebar px-2 pb-2 pt-2.5"
      aria-label={t("Bandejas")}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !editing) return;
        e.stopPropagation();
        setEdit(null);
      }}
    >
      <div data-tauri-drag-region className="flex h-[42px] shrink-0 items-start">
        <Side show={editing}><button type="button" className="h-8 rounded-full px-3 text-[13px] text-muted-foreground hover:bg-accent" onClick={reset}>{t("Restablecer")}</button></Side>
        <span data-tauri-drag-region className="flex-1 self-stretch" />
        <Side show={!editing}>
          <button ref={start} type="button" className={`${btn.soft} mr-1 px-3.5! font-normal! text-foreground!`} disabled={views.length === 0} onClick={() => { setSaid(""); setEdit({ order: views.map((v) => v.id), off: hidden, accounts: accounts.map((a) => a.email) }); }}>{t("Editar")}</button>
          <IconButton label={t("Ocultar la barra lateral (Ctrl B)")} className={btn.round} onClick={onCollapse}><PanelLeftClose {...icon} /></IconButton>
        </Side>
        {/* Not an `IconButton`: it takes the focus by itself, which would show its tooltip. */}
        <Side show={editing}><button ref={finish} type="button" aria-label={t("Listo")} title={t("Listo")} className={btn.round} onClick={done}><Check size={16} strokeWidth={1.6} aria-hidden /></button></Side>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto [overflow-anchor:none]">
        <ul {...byView.list} aria-label={editing ? t("Elegir y reordenar bandejas") : undefined} className="shrink-0">
          {shown.map((v) => {
            const Icon = icons[v.id] ?? Inbox;
            const on = !off.includes(v.id);
            const there = editing || on;
            const always = v.id === "inbox";
            return (
              // The pixel under each one goes with it when it hides.
              <li key={v.id} inert={!there} className={`relative flex items-start overflow-hidden rounded-full transition-[height,opacity] ${slide} ${there ? "h-[31px]" : "h-0 opacity-0"} ${byView.dragged === v.id ? "bg-accent" : ""}`}>
                {/* What is in a row only moves and fades: laying it all out again in each frame drops frames. */}
                <button
                  title={viewName(v)}
                  className={`${row} relative w-full -outline-offset-2 ${editing ? `text-[13px] ${on ? "text-foreground!" : "text-subtle-foreground!"}` : ""}`}
                  role={editing ? "checkbox" : undefined}
                  aria-checked={editing ? on : undefined}
                  disabled={editing && always}
                  aria-current={!editing && v.id === current ? "page" : undefined}
                  onClick={() => (edit ? setEdit({ ...edit, off: on ? [...edit.off, v.id] : edit.off.filter((id) => id !== v.id) }) : onSelect(v.id))}
                >
                  <span aria-hidden className={`absolute left-2.5 transition-[translate,opacity] ${slide} ${editing ? "" : "-translate-x-2 opacity-0"}`}>
                    <span className={`grid size-4 place-items-center rounded-[5px] border ${on ? "border-primary bg-primary text-primary-foreground" : "border-subtle-foreground"} ${always ? "opacity-45" : ""}`}>
                      {on && <Check size={12} strokeWidth={2.4} />}
                    </span>
                  </span>
                  <span className={`flex min-w-0 flex-1 items-center gap-2 transition-[translate] ${slide} ${editing ? "translate-x-[22px] pr-[34px]" : ""}`}>
                    <Icon {...icon} className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{viewName(v)}</span>
                  </span>
                  <span aria-hidden={editing} className={`transition-opacity ${slide} ${editing ? "absolute right-3 opacity-0" : ""}`}><Count n={v.unread} /></span>
                </button>
                <span inert={!editing} className={`absolute right-0 top-px transition-[translate,opacity] ${slide} ${editing ? "" : "translate-x-2 opacity-0"}`}>{byView.grip(v.id)}</span>
              </li>
            );
          })}
        </ul>
        {outbox > 0 && !editing && (
          <button title={t("Bandeja de salida")} className={`${row} mb-px`} aria-current={current === "outbox" ? "page" : undefined} onClick={() => onSelect("outbox")}>
            <ClockArrowUp {...icon} className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{t("Bandeja de salida")}</span>
            <Count n={outbox} />
          </button>
        )}
        {/* The inbox of an account may be above too: only one of them is marked. */}
        <ul {...byAccount.list} className="shrink-0">
          {groups.map((a) => (
            <li key={a.email} className={`rounded-2xl ${byAccount.dragged === a.email ? "bg-accent" : ""}`}>
              <Group account={a} current={visible ? "" : current} editing={editing} grip={byAccount.grip(a.email)} onSelect={onSelect} onPaint={onPaint} onRename={onRename} onDelete={onDelete} onCreate={onCreate} />
            </li>
          ))}
        </ul>
        <span role="status" className="sr-only">{said}</span>
      </div>
      <div className="flex shrink-0 flex-col gap-px pt-2">
        <div className="relative grid">
          <button type="button" className={`${row} ${onStopSync ? "pr-9!" : "disabled:opacity-45"}`} disabled={!onSync} onClick={() => onSync?.()}>
            <RefreshCw {...icon} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{t("Sincronizar")}</span>
          </button>
          {onStopSync && (
            <IconButton label={t("Parar la sincronización")} className="absolute right-2 top-1 grid size-[22px] place-items-center rounded-full bg-primary/6 hover:bg-primary/14" onClick={onStopSync}><Square size={10} aria-hidden className="fill-current" /></IconButton>
          )}
        </div>
        <button type="button" className={row} onClick={onSettings}>
          <Settings {...icon} className="shrink-0" /><span className="min-w-0 flex-1 truncate">{t("Ajustes")}</span>
        </button>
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
