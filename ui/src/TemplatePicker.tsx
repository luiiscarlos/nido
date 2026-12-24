import { t } from "./i18n";
import { type Data, type Template, fields, sample, templates } from "./signatureTemplates";

/**
 * A signature as it will look. `html` is built from escaped text and fixed tags (see
 * `signatureTemplates.ts`) and the links in it do nothing here.
 */
export function Preview({ html, dim }: { html: string; dim?: boolean }) {
  return <div inert className={`text-[13px] leading-[1.45] ${dim ? "opacity-55" : ""}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** The templates, each one shown with an example. `blank` adds the way out to a signature written by hand. */
export function Gallery({ chosen, blank, onPick }: { chosen: string | null; blank?: boolean; onPick: (template: Template | null) => void }) {
  const card = "flex min-h-[112px] flex-col gap-2 rounded-xl border border-input px-3.5 py-3 text-left hover:bg-muted aria-pressed:border-ring aria-pressed:bg-accent";
  return (
    <div role="group" aria-label={t("Plantilla")} className="grid grid-cols-2 gap-3">
      {blank && (
        <button type="button" className={card} onClick={() => onPick(null)}>
          <span className="text-xs text-muted-foreground">{t("En blanco")}</span>
        </button>
      )}
      {templates.map((tp) => (
        <button key={tp.id} type="button" className={card} aria-label={t(tp.name)} aria-pressed={chosen === null ? undefined : chosen === tp.id} onClick={() => onPick(tp)}>
          <span className="text-xs text-muted-foreground">{t(tp.name)}</span>
          <Preview html={tp.build(sample)} />
        </button>
      ))}
    </div>
  );
}

/** What the template asks for. */
export function Form({ data, disabled, onChange }: { data: Data; disabled: boolean; onChange: (data: Data) => void }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
      {fields.map((f, i) => (
        <div key={f.id}>
          <label className="text-[13px] text-muted-foreground" htmlFor={`template-${f.id}`}>{t(f.label)}</label>
          <input
            id={`template-${f.id}`}
            type={f.type}
            autoComplete={f.autoComplete}
            maxLength={200}
            disabled={disabled}
            autoFocus={i === 0}
            value={data[f.id]}
            onChange={(e) => onChange({ ...data, [f.id]: e.target.value })}
            className="mt-1.5 h-[34px] w-full rounded-full border border-input px-3.5 text-[13px]"
          />
        </div>
      ))}
    </div>
  );
}
