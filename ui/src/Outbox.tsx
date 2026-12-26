import { t } from "./i18n";
import { useState } from "react";
import { PenLine, SendHorizontal, Trash2 } from "lucide-react";
import type { Waiting } from "./api";
import { Confirm, IconButton } from "./components/ui";
import { rowActions, rowBox, rowHover } from "./ThreadList";
import { shortDate } from "./format";

/** Why it has not gone out. `why`: what kept the mail of its account waiting the last time. */
const reason = (w: Waiting, why: string | undefined) => {
  switch (w.held) {
    case "rejected": return t("El servidor no lo ha aceptado. Revísalo y envíalo otra vez.");
    case "editing": return t("Se quedó a medio editar.");
    case "undo": return t("Se envía en unos segundos.");
    case "draftGone":
      return w.tried
        ? t("Puede que ya se haya enviado. Mira en Enviados antes de enviarlo otra vez.")
        : t("Su borrador ya no está en Gmail: se borró o se envió desde otro sitio. Mira en Enviados.");
  }
  if (w.tried) return t("La conexión se cortó al enviarlo. Se sabrá si salió cuando vuelva.");
  return why ? t("En espera: {why}.", { why }) : t("En espera de enviarse.");
};

interface Props {
  items: Waiting[];
  reasons: Record<string, string>;
  /** The one open in the form. */
  editing: number | null;
  /** A form is open: another one cannot take its place. */
  writing: boolean;
  busy: boolean;
  /** There is more than one account, so each row says its own. */
  severalAccounts: boolean;
  /** As in the list of mail. */
  wide: boolean;
  onSend: (id: number) => void;
  onEdit: (id: number) => void;
  onDiscard: (id: number) => void;
}

/** The mail waiting to be sent. */
export function Outbox({ items, reasons, editing, writing, busy, severalAccounts, wide, onSend, onEdit, onDiscard }: Props) {
  const [discarding, setDiscarding] = useState<Waiting | null>(null);
  return (
    <>
      <ul className="min-h-0 flex-1 overflow-y-auto pt-3">
        {items.map((w) => {
          const open = w.id === editing;
          // Until the next try tells whether it went out.
          const unsure = w.tried && w.held === null;
          // Held for a moment by the window, which sends it or gives it back.
          const off = busy || open || w.held === "undo";
          const why = open ? t("Lo estás editando.") : reason(w, reasons[w.account]);
          const people = t("Para {people}", { people: w.to });
          const subject = w.subject || t("(sin asunto)");
          const meta = "text-[13px] text-subtle-foreground";
          const end = (
            <>
              {severalAccounts && <span className={`truncate ${wide ? "max-w-32 shrink-0" : "min-w-0"} ${meta}`}>{w.account.split("@")[0]}</span>}
              <time className={`shrink-0 tabular-nums ${meta}`}>{shortDate(w.date)}</time>
            </>
          );
          return (
            <li key={w.id} className={`group relative ${rowHover}`}>
              {wide ? (
                <div className={rowBox(true)}>
                  <span className="w-[200px] shrink-0 truncate font-[660]" title={w.to}>{people}</span>
                  <span className="flex min-w-0 flex-1 items-baseline gap-2">
                    <span className="max-w-[60%] shrink-0 truncate text-foreground dark:text-muted-foreground" title={w.subject}>{subject}</span>
                    <span className={`min-w-0 truncate ${meta}`} title={why}>— {why}</span>
                  </span>
                  {end}
                </div>
              ) : (
                // It grows with the reason, which is never cut: it may say what to check before sending again.
                <div className={`${rowBox(false)} min-h-[104px] pb-3`}>
                  <span className="flex w-full items-baseline gap-2 leading-6">
                    <span className="min-w-[35%] flex-1 truncate font-[660]" title={w.to}>{people}</span>
                    {end}
                  </span>
                  <span className="block w-full truncate leading-[21px] text-foreground dark:text-muted-foreground" title={w.subject}>{subject}</span>
                  <span className={`leading-[18px] [overflow-wrap:anywhere] ${meta}`}>{why}</span>
                </div>
              )}
              <div className={`${rowActions} h-10 ${wide ? "bottom-0.5" : "bottom-2"}`}>
                <IconButton label={w.held === "draftGone" ? t("Enviar otra vez") : t("Enviar ahora")} disabled={off} onClick={() => onSend(w.id)}><SendHorizontal size={16} aria-hidden /></IconButton>
                <IconButton label={t("Editar")} disabled={off || unsure || writing} onClick={() => onEdit(w.id)}><PenLine size={16} aria-hidden /></IconButton>
                <IconButton label={t("Descartar")} disabled={off || unsure} onClick={() => setDiscarding(w)}><Trash2 size={16} aria-hidden /></IconButton>
              </div>
            </li>
          );
        })}
      </ul>
      {discarding && (
        <Confirm title={t("¿Descartar este mensaje?")} action={t("Descartar")} destructive onClose={() => setDiscarding(null)} onConfirm={() => { onDiscard(discarding.id); setDiscarding(null); }}>
          {t("Se borra de este equipo y no se envía. No se puede deshacer.")}
        </Confirm>
      )}
    </>
  );
}
