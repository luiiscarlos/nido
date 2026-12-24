import type { Text } from "./i18n";
import { t } from "./i18n";

/** What a template asks for. */
export interface Data {
  name: string;
  role: string;
  company: string;
  phone: string;
  email: string;
  web: string;
}

export const empty: Data = { name: "", role: "", company: "", phone: "", email: "", web: "" };

/** In the order of the form. */
export const fields: { id: keyof Data; label: Text; type: "text" | "tel" | "email" | "url"; autoComplete: string }[] = [
  { id: "name", label: "Nombre", type: "text", autoComplete: "off" },
  { id: "role", label: "Cargo", type: "text", autoComplete: "off" },
  { id: "company", label: "Empresa", type: "text", autoComplete: "off" },
  { id: "phone", label: "Teléfono", type: "tel", autoComplete: "off" },
  { id: "email", label: "Correo", type: "email", autoComplete: "off" },
  { id: "web", label: "Web", type: "url", autoComplete: "off" },
];

/** Made up, to show what each template looks like before anything is written. */
export const sample: Data = {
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

const clean = (d: Data): Data => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.trim()])) as unknown as Data;

export interface Template {
  id: string;
  name: Text;
  /** The signature as HTML, using only what the cleaner of the message keeps. Everything written goes in escaped. */
  build: (data: Data) => string;
}

export const templates: Template[] = [
  {
    id: "simple",
    name: "Sencilla",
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
    build: (raw) => {
      const d = clean(raw);
      return lines(join([bold(d.name), esc(d.role), esc(d.company), esc(d.phone), d.email && mailLink(d.email), d.web && webLink(d.web)], " | "));
    },
  },
  {
    id: "featured",
    name: "Destacada",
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
