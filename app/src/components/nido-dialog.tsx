import React from 'react';
import ReactDOM from 'react-dom';
import { Info, OctagonAlert, Trash2 } from 'lucide-react';
import { localized } from 'mailspring-exports';

// Nido: the app's blocking confirmation (mockup «Confirmación propia»), in place of the native
// Windows message box. `showNidoDialog` mirrors the options of Electron's `showMessageBox` that the
// app uses (message = the title, detail = the body, buttons, defaultId, cancelId) and resolves
// with the index of the pressed button. `kind: 'danger'` paints the default button red.

export interface NidoDialogOptions {
  type?: 'none' | 'info' | 'error' | 'question' | 'warning';
  kind?: 'confirm' | 'danger' | 'error';
  // Electron's `message` is the headline; when a `title` is also given it is the headline and
  // `message` becomes the body.
  title?: string;
  message: string;
  detail?: string;
  buttons?: string[];
  defaultId?: number;
  cancelId?: number;
  // Form fields between the body and the buttons; their values are read by the caller. A form
  // has no icon in its title.
  fields?: React.ReactNode;
}

interface DialogViewProps extends NidoDialogOptions {
  onDone: (index: number) => void;
}

const ICONS = { confirm: Info, danger: Trash2, error: OctagonAlert };

function DialogView({
  message,
  detail,
  kind,
  type,
  buttons,
  defaultId,
  cancelId,
  fields,
  onDone,
}: DialogViewProps) {
  const labels = buttons && buttons.length ? buttons : [localized('Okay')];
  const tone = kind || (type === 'error' ? 'error' : 'confirm');
  const primary = defaultId ?? 0;
  const cancel = cancelId ?? (labels.length > 1 ? labels.length - 1 : 0);
  const Icon = ICONS[tone];
  const ref = React.useRef<HTMLDivElement>(null);
  const previous = React.useRef(document.activeElement as HTMLElement | null);

  React.useEffect(() => {
    const el = ref.current;
    // A destructive dialog starts on its safe option.
    const start = tone === 'danger' && labels.length > 1 ? cancel : primary;
    (el.querySelector(`[data-index="${start}"]`) as HTMLElement)?.focus();
    const prev = previous.current;
    return () => prev && document.contains(prev) && prev.focus();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Blocking: keys never reach the window behind.
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onDone(cancel);
    } else if (e.key === 'Tab') {
      const focusable = Array.from(
        ref.current.querySelectorAll('input, select, button, [tabindex="0"]')
      ) as HTMLElement[];
      const at = focusable.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      focusable[(at + (e.shiftKey ? -1 : 1) + focusable.length) % focusable.length].focus();
    }
  };

  return (
    <div
      className="nido-dialog-scrim"
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        ref={ref}
        className={`nido-dialog ${tone}${fields ? ' form' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="nido-dialog-title"
        aria-describedby={detail ? 'nido-dialog-body' : undefined}
      >
        <div className="nido-dialog-title" id="nido-dialog-title">
          {!fields && <Icon size={18} strokeWidth={1.6} aria-hidden="true" />}
          {message}
        </div>
        {detail && (
          <p className="nido-dialog-body" id="nido-dialog-body">
            {detail}
          </p>
        )}
        {fields && <div className="nido-dialog-fields">{fields}</div>}
        <div className="nido-dialog-actions">
          {labels
            .map((label, index) => ({ label, index }))
            .reverse()
            .map(({ label, index }) => (
              <button
                key={index}
                type="button"
                data-index={index}
                className={`nido-dialog-button${index === primary ? (tone === 'danger' ? ' danger' : ' primary') : ''}`}
                onClick={() => onDone(index)}
              >
                {label}
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}

let queue: Promise<unknown> = Promise.resolve();

export function showNidoDialog(raw: NidoDialogOptions): Promise<number> {
  const options =
    raw.title && !raw.detail
      ? { ...raw, message: raw.title, detail: raw.detail || raw.message }
      : raw;
  const run = () =>
    new Promise<number>((resolve) => {
      const host = document.createElement('div');
      host.className = 'nido-dialog-host';
      document.body.appendChild(host);
      let closing = false;
      const done = (index: number) => {
        if (closing) return;
        closing = true;
        // Stays mounted for its exit animation (nido-dialog.less), which ignores the pointer.
        host.classList.add('closing');
        setTimeout(() => {
          ReactDOM.unmountComponentAtNode(host);
          host.remove();
          resolve(index);
        }, 100);
      };
      ReactDOM.render(<DialogView {...options} onDone={done} />, host);
    });
  // One dialog at a time: a second request waits for the first to be answered.
  const next = queue.then(run);
  queue = next.catch(() => 0);
  return next;
}
