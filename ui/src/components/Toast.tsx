import { type ReactNode } from "react";
import { X } from "lucide-react";
import { t } from "../i18n";
import { btn } from "./ui";

/**
 * Where the notices float, over everything, at the bottom and centred. One per window and always
 * mounted: a screen reader reads what appears in it. Its children are `Toast`s.
 */
export function Toasts({ children }: { children?: ReactNode }) {
  return (
    <div role="region" aria-label={t("Avisos")} aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-[60] flex flex-col items-center gap-2 px-4">
      {children}
    </div>
  );
}

/**
 * A short notice that floats. `action`: what it offers to do now. `duration` (ms): how long it
 * stays, drawn as a line that runs out; whoever shows it removes it at that time. `onClose`: it
 * can be dismissed.
 */
export function Toast({ children, action, duration, onClose }: {
  children: ReactNode;
  action?: { label: string; onClick: () => void; disabled?: boolean };
  duration?: number;
  onClose?: () => void;
}) {
  return (
    <div className="pointer-events-auto relative flex min-h-11 max-w-[min(520px,100%)] items-center gap-1 overflow-hidden rounded-xl border border-border bg-popover py-1 pl-4 pr-1.5 text-[13px] text-foreground shadow-lg [animation:toast-in_220ms_var(--ease-nido)]">
      <span className="min-w-0 py-1.5 [overflow-wrap:anywhere]">{children}</span>
      {action && (
        <button type="button" className={`${btn.ghost} shrink-0 font-medium text-primary`} disabled={action.disabled} onClick={action.onClick}>{action.label}</button>
      )}
      {onClose && (
        <button type="button" className={`${btn.icon} size-7 shrink-0 text-muted-foreground`} aria-label={t("Cerrar aviso")} onClick={onClose}><X size={14} aria-hidden /></button>
      )}
      {duration !== undefined && (
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-primary/40 motion-reduce:hidden" style={{ animation: `toast-timer ${duration}ms linear forwards` }} />
      )}
    </div>
  );
}
