import { t } from "./i18n";
import { useState } from "react";
import { PenLine, SendHorizontal, Trash2 } from "lucide-react";
import type { Waiting } from "./api";
import { Confirm, btn } from "./components/ui";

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
  onSend: (id: number) => void;
  onEdit: (id: number) => void;
  onDiscard: (id: number) => void;
}

/** The mail waiting to be sent. */
export function Outbox({ items, reasons, editing, writing, busy, onSend, onEdit, onDiscard }: Props) {
  const [discarding, setDiscarding] = useState<Waiting | null>(null);
  return (
    <>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {items.map((w) => {
          const open = w.id === editing;
          // Until the next try tells whether it went out.
          const unsure = w.tried && w.held === null;
          // Held for a moment by the window, which sends it or gives it back.
          const off = busy || open || w.held === "undo";
          return (
            <li key={w.id} className="border-b border-border px-[18px] py-3">
              <p className="truncate text-[13px] font-semibold" title={w.to}>{t("Para {people}", { people: w.to })}</p>
              <p className="mt-0.5 truncate text-[13px]" title={w.subject}>{w.subject || t("(sin asunto)")}</p>
              <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{open ? t("Lo estás editando.") : reason(w, reasons[w.account])}</p>
              <div className="-ml-2.5 mt-1.5 flex flex-wrap gap-0.5 text-muted-foreground">
                <button className={`${btn.ghost} h-7! px-2.5!`} disabled={off} onClick={() => onSend(w.id)}><SendHorizontal size={14} aria-hidden />{w.held === "draftGone" ? t("Enviar otra vez") : t("Enviar ahora")}</button>
                <button className={`${btn.ghost} h-7! px-2.5!`} disabled={off || unsure || writing} onClick={() => onEdit(w.id)}><PenLine size={14} aria-hidden />{t("Editar")}</button>
                <button className={`${btn.ghost} h-7! px-2.5!`} disabled={off || unsure} onClick={() => setDiscarding(w)}><Trash2 size={14} aria-hidden />{t("Descartar")}</button>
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
