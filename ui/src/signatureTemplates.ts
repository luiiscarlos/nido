import type { Text } from "./i18n";
import { t } from "./i18n";

/** What a template asks for, by the id of each field. */
export type Values = Record<string, string>;

/** What the templates of nido ask for. */
interface Data {
  name: string;
  role: string;
  company: string;
  phone: string;
  email: string;
  web: string;
}

export const empty: Values = {};

/** One input of the form. `own`: the label is what the person wrote in the hole, not a text to translate. */
export interface Field {
  id: string;
  label: string;
  type: "text" | "tel" | "email" | "url";
  autoComplete: string;
  own?: boolean;
}

export const labelOf = (f: Field) => (f.own ? f.label : t(f.label as Text));

/** In the order of the form. */
const fields: Field[] = [
  { id: "name", label: "Nombre", type: "text", autoComplete: "off" },
  { id: "role", label: "Cargo", type: "text", autoComplete: "off" },
  { id: "company", label: "Empresa", type: "text", autoComplete: "off" },
  { id: "phone", label: "Teléfono", type: "tel", autoComplete: "off" },
  { id: "email", label: "Correo", type: "email", autoComplete: "off" },
  { id: "web", label: "Web", type: "url", autoComplete: "off" },
];

/** Made up, to show what each template looks like before anything is written. */
const sample: Data = {
  name: "Ana García",
  role: "Directora de proyectos",
  company: "Estudio Ejemplo",
  phone: "+34 600 000 000",
  email: "ana@ejemplo.com",
  web: "ejemplo.com",
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A web address that opens with `http` or `https`; anything else is left as plain text. `host:8080` is an address, not a scheme. */
const webLink = (text: string) => {
  const address = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text) ? text : `https://${text}`;
  return /^https?:\/\/[^\s"<>]+$/i.test(address) ? `<a href="${esc(address)}">${esc(text)}</a>` : esc(text);
};
const mailLink = (text: string) => (/^[^\s@<>"?&=]+@[^\s@<>"?&=]+$/.test(text) ? `<a href="mailto:${esc(text)}">${esc(text)}</a>` : esc(text));

const bold = (s: string) => (s ? `<b>${esc(s)}</b>` : "");
const italic = (s: string) => (s ? `<i>${esc(s)}</i>` : "");
const join = (parts: string[], by: string) => parts.filter(Boolean).join(by);
/** One line each, without the empty ones. */
const lines = (...rows: string[]) => rows.filter(Boolean).map((r) => `<div>${r}</div>`).join("");
const gap = "<div><br></div>";

/** What was written in a field; a name like `constructor` is not a thing that was written. */
export const valueOf = (values: Values, id: string) => (Object.hasOwn(values, id) ? (values[id] ?? "") : "");

const clean = (values: Values): Data => Object.fromEntries(fields.map((f) => [f.id, valueOf(values, f.id).trim()])) as unknown as Data;

export interface Template {
  id: string;
  /** `own`: the name the person gave it. */
  name: string;
  own?: boolean;
  fields: Field[];
  /** What shows before anything is written. */
  sample: Values;
  /** The signature as HTML, using only what the cleaner of the message keeps. Everything written goes in escaped. */
  build: (values: Values) => string;
}

export const nameOf = (tp: Template) => (tp.own ? tp.name : t(tp.name as Text));

/** Whether anything was written in the form of the template. */
export const written = (tp: Template, values: Values) => tp.fields.some((f) => valueOf(values, f.id).trim() !== "");

/** A hole is `{{name}}`: short, and no tags nor braces inside. */
const HOLE = /\{\{\s*([^{}<>\s](?:[^{}<>]{0,38}[^{}<>\s])?)\s*\}\}/g;

/** Formatting that cuts a hole in two (`{{<b>Name</b>}}`) is taken off, so that it is still one hole. */
const joined = (html: string) => html.replace(/\{\{[^{}]{0,300}\}\}/g, (hole) => hole.replace(/<[^>]*>/g, ""));

/** The names of the holes in a design, each once, in the order they appear. */
export const holes = (html: string) => [...new Set([...joined(html).matchAll(HOLE)].map((m) => m[1] ?? ""))];

/** A design the person made: what is written in each hole goes in escaped, and a hole left empty leaves nothing. */
export const own = (design: { id: number; name: string; html: string }): Template => {
  const html = joined(design.html);
  const names = holes(html);
  return {
    id: `own-${design.id}`,
    name: design.name,
    own: true,
    fields: names.map((n) => ({ id: n, label: n, type: "text", autoComplete: "off", own: true })),
    sample: Object.fromEntries(names.map((n) => [n, n])),
    // A hole inside an `href` can only lead to http, https or mailto (Rust cleans it again on save and send).
    build: (values) =>
      html
        .replace(HOLE, (_, n: string) => esc(valueOf(values, n).trim()))
        .replace(/\bhref="([^"]*)"/gi, (m, url: string) => (/^(https?:|mailto:)/i.test(url.trim()) ? m : 'href="#"')),
  };
};

export const templates: Template[] = [
  {
    id: "simple",
    name: "Sencilla",
    fields,
    sample: { ...sample },
    build: (raw) => {
      const d = clean(raw);
      return lines(
        bold(d.name),
        join([esc(d.role), esc(d.company)], ", "),
        join([d.phone && esc(d.phone), d.email && mailLink(d.email), d.web && webLink(d.web)], " · "),
      );
    },
  },
  {
    id: "classic",
    name: "Clásica",
    fields,
    sample: { ...sample },
    build: (raw) => {
      const d = clean(raw);
      return (
        lines(esc(t("Un saludo,"))) + gap +
        lines(
          bold(d.name),
          italic(d.role),
          esc(d.company),
          d.phone && `${esc(t("Tel."))} ${esc(d.phone)}`,
          d.email && mailLink(d.email),
          d.web && webLink(d.web),
        )
      );
    },
  },
  {
    id: "compact",
    name: "Compacta",
    fields,
    sample: { ...sample },
    build: (raw) => {
      const d = clean(raw);
      return lines(join([bold(d.name), esc(d.role), esc(d.company), esc(d.phone), d.email && mailLink(d.email), d.web && webLink(d.web)], " | "));
    },
  },
  {
    id: "featured",
    name: "Destacada",
    fields,
    sample: { ...sample },
    build: (raw) => {
      const d = clean(raw);
      return (
        lines(d.name && `<font size="4"><b>${esc(d.name)}</b></font>`, join([italic(d.role), esc(d.company)], " · ")) +
        (d.phone || d.email || d.web ? gap : "") +
        lines(d.phone && esc(d.phone), d.email && mailLink(d.email), d.web && webLink(d.web))
      );
    },
  },
];
