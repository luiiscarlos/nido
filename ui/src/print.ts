import type { Message } from "./api";
import { longDate } from "./format";
import { t } from "./i18n";

// Black on white and one page after another, whatever the theme. `overflow` stays as it is: hidden, only the first page would come out.
// Our header stays above the message, which cannot use `position`: with a negative margin it would cover who sent it.
const STYLE =
  ":root{color-scheme:light}body{margin:0;font:11pt/1.5 system-ui,sans-serif;color:#1a1a1a;overflow-wrap:anywhere}" +
  "table,img{max-width:100%}img{height:auto}a{color:inherit}pre{margin:0;font:inherit;white-space:pre-wrap}" +
  "body>header:first-of-type{position:relative;z-index:1;background:#fff;margin-bottom:16pt;padding-bottom:10pt;border-bottom:1px solid #cfcfcf;font-size:10pt}body>header:first-of-type h1{margin:0 0 6pt;font-size:16pt;line-height:1.2}body>header:first-of-type p{margin:0}";

// It comes from the message, and goes as text.
const safe = (text: string) => { const el = window.document.createElement("p"); el.textContent = text; return el.innerHTML; };

/** A message as a page to print: who, when, the subject and the text, without its attachments. */
export function document(m: Message) {
  const subject = safe(m.subject || t("(sin asunto)"));
  const lines = [t("De: {people}", { people: m.from }), t("Para: {people}", { people: m.to.join(", ") }), longDate(m.date, "exact")];
  // The pictures that are blocked are not in `html` either.
  return (
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'${m.blockedImages ? "" : "; img-src https:"}">` +
    `<title>${subject}</title><style>${STYLE}</style><body><header><h1>${subject}</h1>${lines.map((l) => `<p>${safe(l)}</p>`).join("")}</header>${m.html ?? `<pre>${safe(m.text ?? "")}</pre>`}`
  );
}

let last: HTMLIFrameElement | null = null;

/** Opens the print dialog of the system with one message. */
export function printMessage(m: Message) {
  // Not every system says when it has finished printing.
  last?.remove();
  const frame = window.document.createElement("iframe");
  last = frame;
  // `allow-modals` is for the dialog, which we ask for from here. No scripts, as in the reader: never add `allow-scripts`.
  frame.sandbox.add("allow-same-origin", "allow-modals");
  frame.referrerPolicy = "no-referrer";
  frame.ariaHidden = "true";
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  frame.srcdoc = document(m);
  // The load waits for the pictures.
  frame.onload = () => {
    const view = frame.contentWindow;
    view?.addEventListener("afterprint", () => frame.remove());
    view?.print();
  };
  window.document.body.append(frame);
}
