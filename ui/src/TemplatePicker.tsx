import { t } from "./i18n";
import { Trash2 } from "lucide-react";
import { type Field, type Template, type Values, labelOf, nameOf, templates, valueOf } from "./signatureTemplates";

/**
 * A signature as it will look. `html` is built from escaped text and fixed tags (see
 * `signatureTemplates.ts`) and the links in it do nothing here.
 */
export function Preview({ html, dim }: { html: string; dim?: boolean }) {
  return <div inert className={`text-[13px] leading-[1.45] ${dim ? "opacity-55" : ""}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * The templates, each one shown with an example. `blank` adds the way out to a signature written
 * by hand. `own`: the designs the person made, which can be taken away with `onDelete`.
 */
export function Gallery({ chosen, blank, own = [], onPick, onDelete }: {
  chosen: string | null;
  blank?: boolean;
  own?: Template[];
  onPick: (template: Template | null) => void;
  onDelete?: (template: Template) => void;
}) {
  const card = "flex min-h-[112px] flex-col gap-2 rounded-xl border border-input px-3.5 py-3 text-left hover:bg-muted aria-pressed:border-ring aria-pressed:bg-accent";
  return (
    <div role="group" aria-label={t("Plantilla")} className="grid grid-cols-2 gap-3">
      {blank && (
        <button type="button" className={card} onClick={() => onPick(null)}>
          <span className="text-xs text-muted-foreground">{t("En blanco")}</span>
        </button>
      )}
      {[...templates, ...own].map((tp) => (
        <div key={tp.id} className="relative flex">
          <button type="button" className={`${card} w-full`} aria-label={nameOf(tp)} aria-pressed={chosen === null ? undefined : chosen === tp.id} onClick={() => onPick(tp)}>
            <span className="min-w-0 truncate pr-7 text-xs text-muted-foreground">{nameOf(tp)}</span>
            <Preview html={tp.build(tp.sample)} />
          </button>
          {tp.own && onDelete && (
            <button
              type="button"
              className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-accent"
              aria-label={t("Eliminar la plantilla «{name}»", { name: tp.name })}
              onClick={() => onDelete(tp)}
            >
              <Trash2 size={14} aria-hidden />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/** What the template asks for. */
export function Form({ fields, data, disabled, onChange }: { fields: Field[]; data: Values; disabled: boolean; onChange: (data: Values) => void }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
      {fields.map((f, i) => (
        <div key={f.id}>
          <label className="text-[13px] text-muted-foreground" htmlFor={`template-${i}`}>{labelOf(f)}</label>
          <input
            id={`template-${i}`}
            type={f.type}
            autoComplete={f.autoComplete}
            maxLength={200}
            disabled={disabled}
            autoFocus={i === 0}
            value={valueOf(data, f.id)}
            onChange={(e) => onChange({ ...data, [f.id]: e.target.value })}
            className="mt-1.5 h-[34px] w-full rounded-full border border-input px-3.5 text-[13px]"
          />
        </div>
      ))}
    </div>
  );
}
