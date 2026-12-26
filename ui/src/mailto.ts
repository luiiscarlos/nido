import type { Start } from "./Composer";

// Visible characters only: no controls, no zero-width or direction marks, and a plain domain.
const ADDRESS = /^[^\s@<>,;"&=#%:/?\\\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+@[\p{L}\p{N}.-]+$/u;

// The same inside a text, with a dot in the domain. The lengths are bounded: the text is someone else's, and must not make it slow.
const WITHIN = /([^\s@<>,;:"'`()[\]{}|*&=#%/?\\\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]{1,64}@(?:[\p{L}\p{N}-]{1,63}\.){1,8}[\p{L}\p{N}-]{2,63})/u;
const JOINED = /[^\s@<>,;:"'`()[\]{}|*&=#%/?\\\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/u;

/** The text cut around its addresses: the odd pieces are the addresses. */
export const byAddress = (text: string) => {
  const pieces = text.split(WITHIN);
  const out = [pieces[0]];
  for (let i = 1; i < pieces.length; i += 2)
    // Longer than the bounds: what was found is the end or the start of another address, so it stays as text.
    if (JOINED.test(pieces[i - 1].slice(-1)) || /^\.?[\p{L}\p{N}-]/u.test(pieces[i + 1])) out[out.length - 1] += pieces[i] + pieces[i + 1];
    else out.push(pieces[i], pieces[i + 1]);
  return out;
};

export const mailtoOf = (address: string) => `mailto:${encodeURIComponent(address)}`;

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return "";
  }
};

/** Only addresses that look like one, each once, as the composer writes a list. */
const addresses = (list: string) => {
  const seen = [...new Set(list.split(/[,;]/).map((a) => a.trim()).filter((a) => ADDRESS.test(a)))].slice(0, 50);
  return seen.map((a) => `${a}, `).join("");
};

/** No control characters (the line breaks of the body stay), and no more than `max` characters. */
const plain = (s: string, max: number) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, "").slice(0, max);

/**
 * What a `mailto:` link of a message asks for, as a new message to write, or `null` if it is not one.
 * The link comes from a message of someone else: only `to`, `cc`, `subject` and `body` are read. `bcc`,
 * `attach` and any other field are dropped, so that a link cannot copy the message to a hidden address
 * or attach a file; the person reads what was filled in before sending.
 */
export const mailto = (url: string, account: string): Start | null => {
  if (!/^mailto:/i.test(url)) return null;
  const rest = url.slice("mailto:".length);
  const cut = rest.indexOf("?");
  const [path, query] = cut < 0 ? [rest, ""] : [rest.slice(0, cut), rest.slice(cut + 1)];
  const fields: Record<string, string> = {};
  for (const pair of query.split("&")) {
    const at = pair.indexOf("=");
    const name = decode(at < 0 ? pair : pair.slice(0, at)).toLowerCase();
    if (["to", "cc", "subject", "body"].includes(name) && !(name in fields)) fields[name] = decode(at < 0 ? "" : pair.slice(at + 1));
  }
  return {
    account,
    mode: { kind: "new" },
    to: addresses([decode(path), fields.to ?? ""].join(",")),
    cc: addresses(fields.cc ?? ""),
    subject: plain(fields.subject ?? "", 300).replace(/\n/g, " "),
    text: plain(fields.body ?? "", 10000),
  };
};
