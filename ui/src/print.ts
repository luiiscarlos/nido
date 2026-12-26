import type { Message } from "./api";
import { longDate } from "./format";
import { t } from "./i18n";

// Black on white and one page after another, whatever the theme. `overflow` stays as it is: hidden, only the first page would come out.
// Our header stays above the message, which cannot use `position`: with a negative margin it would cover who sent it.
const STYLE =
  ":root{color-scheme:light}body{margin:0;font:11pt/1.5 system-ui,sans-serif;color:#1a1a1a;overflow-wrap:anywhere}" +
  "table,img{max-width:100%}img{height:auto}a{color:inherit}pre{margin:0;font:inherit;white-space:pre-wrap}" +
  "body>header:first-of-type{position:relative;z-index:1;background:#fff;margin-bottom:16pt;padding-bottom:10pt;border-bottom:1px solid #cfcfcf;font-size:10pt}body>header:first-of-type h1{margin:0 0 6pt;font-size:16pt;line-height:1.2}body>header:first-of-type p{margin:0}";

let last: HTMLIFrameElement | null = null;

/** Opens the print dialog of the system with one message: who, when, the subject and the text, without its attachments. */
export function printMessage(m: Message) {
  // Not every system says when it has finished printing.
  last?.remove();
  const frame = document.createElement("iframe");
  last = frame;
  // `allow-modals` is for the dialog, which we ask for from here. No scripts, as in the reader: never add `allow-scripts`.
  frame.sandbox.add("allow-same-origin", "allow-modals");
  frame.referrerPolicy = "no-referrer";
  frame.ariaHidden = "true";
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  // The pictures that are blocked are not in `html` either. The load waits for the others.
  frame.srcdoc =
    `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'${m.blockedImages ? "" : "; img-src https:"}">` +
    `<style>${STYLE}</style><body><header></header>${m.html ?? "<pre></pre>"}`;
  frame.onload = () => {
    const [doc, view] = [frame.contentDocument, frame.contentWindow];
    if (!doc || !view) return;
    // As text: it comes from the message.
    const line = (tag: string, text: string) => { const el = doc.createElement(tag); el.textContent = text; return el; };
    const subject = m.subject || t("(sin asunto)");
    doc.title = subject;
    doc.querySelector("header")!.append(line("h1", subject), line("p", t("De: {people}", { people: m.from })), line("p", t("Para: {people}", { people: m.to.join(", ") })), line("p", longDate(m.date, "exact")));
    if (m.html === null) doc.querySelector("pre")!.textContent = m.text;
    view.addEventListener("afterprint", () => frame.remove());
    view.print();
  };
  document.body.append(frame);
}
