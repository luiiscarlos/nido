import { Channel, invoke } from "@tauri-apps/api/core";
import { explain, type Failure } from "./errors";
import { language } from "./i18n";

/** The views whose messages the others leave out: reading and acting there only reaches what is in them. */
export type Place = "trash" | "spam" | null;

export interface View {
  id: string;
  /** The view it is part of, for a mailbox of one account; `null`: a label. `viewName` names them all. */
  role?: string | null;
  /** Of a label, or the address of an account when this is its inbox. */
  name?: string | null;
  unread: number;
  place: Place;
  /** Of a label that has one, as `#rrggbb`. */
  color?: string | null;
}

/** A view of the top of the sidebar. They come in the order the person chose. */
export interface UnifiedView extends View {
  /** It gathers more than one account. */
  together: boolean;
  /** Its place in the default order. */
  rank: number;
  /** Shown until the person chooses which ones are. */
  usual: boolean;
}

export interface AccountBoxes {
  /** What the commands call it, unlike the address. */
  id: string;
  email: string;
  /** `id` is the view id the list asks for (`mb:<account>/<mailbox>`). */
  boxes: View[];
  /** The ones its labels can have, in rows of eight hues, each darker. Empty: it has no labels, only folders. */
  colors: string[];
}

/** Whether a conversation is in the inbox, archived, or neither (only sent mail or drafts). */
export type Filed = "inbox" | "archive" | null;

export interface Thread {
  account: string;
  id: string;
  /** Id of the latest message. */
  message: string;
  from: string;
  /** Of who sent the latest message, as a `data:` address. */
  photo: string | null;
  /** Of `logos/`. */
  logo: string | null;
  /** What kind of mail it is, if the sender is confirmed. */
  kind: SenderKind | null;
  /** Address of the other side of the conversation; may be empty. */
  address: string;
  subject: string;
  snippet: string;
  /** Unix seconds of the latest message. */
  date: number | null;
  messages: number;
  unread: number;
  starred: boolean;
  /** What arrives in it leaves the inbox on each sync. */
  muted: boolean;
  /** It has a flag, which is not the star. */
  flagged: boolean;
  filed: Filed;
  /** View ids of the labels that some of its messages carry. */
  labels: string[];
  /** The latest message has more people to answer than its sender. */
  replyAll: boolean;
}

/** How a view is sorted. Reversed: oldest, smallest or Z first. */
export interface Sort {
  by: "date" | "size" | "subject";
  reversed: boolean;
}

export interface Filters {
  unread: boolean;
  /** Only mail whose content is kept here: of the rest it is not known. */
  attachments: boolean;
  /** Where the list starts, in seconds, when it does not at the top. Only by date. */
  start: number | null;
}

export interface ThreadsPage {
  pinned: Thread[];
  threads: Thread[];
  /** Messages in the whole view that pass the filters, not in the page. */
  total: number;
  sort: Sort;
  more: boolean;
}

export interface Attachment {
  name: string;
  kind: string;
  size: number;
}

/** A person the account has dealt with, to suggest in a recipient field. */
export interface Contact {
  name: string | null;
  email: string;
}

/** Who the replies to a message go to. */
export interface Recipients {
  /** Who a plain reply goes to: in a message of one's own, the people it was sent to. */
  replyTo: string;
  /** Who a reply to everyone goes to; `null` if it is the same as a plain reply. */
  replyAll: { to: string; cc: string } | null;
  /** `false` if it may ask for it and it is not known yet: `replyRecipients` finds out. */
  replyKnown: boolean;
}

export interface Printers {
  /** The number of what is being printed. */
  n: number;
  printers: string[];
  default: string | null;
}

export interface PrintOptions {
  /** `null`: to a PDF in Downloads. */
  printer: string | null;
  copies: number;
  /** Like `1-3, 5`. Empty: all. */
  pages: string;
  landscape: boolean;
  color: boolean;
  bothSides: boolean;
}

/** As in `crates/app/src/senders.rs`. */
export type SenderKind = "shopping" | "money" | "travel" | "leisure" | "social" | "services" | "security";

export interface FileMessage {
  /** What it is asked for by. */
  n: number;
  /** Of the file. */
  name: string;
  message: Message;
}

export interface Message extends Recipients {
  id: string;
  from: string;
  /** `data:` address. */
  photo: string | null;
  /** Of `logos/`. */
  logo: string | null;
  kind: SenderKind | null;
  to: string[];
  date: number | null;
  subject: string;
  snippet: string;
  unread: boolean;
  draft: boolean;
  /** Ids of its mailboxes, as in `AccountBoxes`. Some are not listed there (internal to Gmail). */
  mailboxes: string[];
  text: string | null;
  /** Sanitised in Rust: safe to show inside a sandboxed frame, nothing else. */
  html: string | null;
  /** The HTML sets colours of its own: it goes on a light page whatever the theme. */
  ownColors: boolean;
  blockedImages: boolean;
  attachments: Attachment[];
}

/** What the notices of new mail say: who writes and the subject, only that there is mail, or no notices. */
export type Notices = "full" | "plain" | "off";

export type Action =
  | { kind: "read" | "unread" | "star" | "unstar" | "archive" | "trash" | "spam" | "restore" | "pin" | "unpin" | "flag" | "unflag" | "mute" | "unmute" }
  | { kind: "move"; mailbox: string }
  | { kind: "label"; mailbox: string; on: boolean };

export interface Mailbox {
  id: string;
  role?: string | null;
  name: string;
}

export interface Label extends Mailbox {
  color: string | null;
  /** How many of the conversations asked about carry it. */
  threads: number;
}

export interface SearchResults {
  threads: Thread[];
  notice: string | null;
}

export interface Draft {
  /** Id of the account, or its address as the sidebar shows it. */
  account: string;
  mode:
    | { kind: "new" }
    | { kind: "reply" | "forward" | "forwardAttached"; id: string }
    | { kind: "draft"; inReplyTo: string | null; references: string[]; threadId: string | null };
  to: string;
  cc: string;
  bcc: string;
  /** Where the answers go, if not to the account. */
  replyTo: string;
  subject: string;
  text: string;
  /** What was written with its formatting; Rust sanitises it on the way in and out. `null`: only text. */
  html: string | null;
  files: { name: string; contentType: string; data: string }[];
  /** Id of the signature that goes under what was written. `null`: none (a draft opened again has its own in the text). */
  signature: number | null;
}

export interface Signature {
  id: number;
  name: string;
  /** Clean: what the editor makes. */
  html: string;
  default: boolean;
  /** It has a picture, which goes in the message under the text. */
  image: boolean;
}

/** A design of signature with holes `{{like this}}`. */
export interface SignatureTemplate {
  id: number;
  name: string;
  /** Clean. */
  html: string;
}

/** The picture of a signature: PNG, JPEG or GIF, in base64. */
export interface SignatureImage {
  contentType: string;
  data: string;
}

/** For checking what is written. */
export interface Dictionary {
  /** As in `es` or `pt-BR`. */
  code: string;
  /** Of its download. `null`: it comes with nido. */
  size: number | null;
  ready: boolean;
}

/** A message of the outbox. */
export interface Waiting {
  id: number;
  /** The address, as in `accounts`. */
  account: string;
  to: string;
  subject: string;
  /** When it went into the outbox, in Unix seconds. `null`: not noted then. */
  date: number | null;
  /** It may have been sent. */
  tried: boolean;
  /** Not tried again until the person decides. `null`: it goes out by itself. */
  held: "rejected" | "draftGone" | "editing" | "undo" | null;
}

/** What became of a message just written. `waiting`: it is in the outbox. `draftGone` and `rejected`: nothing was sent nor kept. */
export type Sent =
  | { kind: "sent" | "draftGone" }
  | { kind: "held"; id: number }
  | { kind: "waiting"; why: string | null }
  | { kind: "rejected"; draft: string | null };

/** A draft for the form. `id`: its draft in Gmail. `formatted`: it has formatting that saving it from here loses. */
export interface OpenDraft<Id> {
  id: Id;
  formatted: boolean;
  draft: Draft;
}

/** A command. It fails with the text to show. */
const call = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  invoke<T>(command, args).catch((e) => {
    throw explain(e);
  });

export type SmtpSecurity = "tls" | "startTls";

/** The servers of a provider that is known, to fill the form in. */
export interface Preset {
  id: string;
  name: string;
  imapHost: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: SmtpSecurity;
  saveSent: boolean;
}

export interface ProviderInfo {
  id: string;
  name: string;
  /** `browser`: the person signs in on the provider's page. `password`: in a form. */
  kind: "browser" | "password";
  presets: Preset[];
}

export interface ImapSettings {
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: SmtpSecurity;
  username: string;
  saveSent: boolean;
}

export const api = {
  /** `saved`: id of the draft it finishes. `replaces`: the message of the outbox it is the new version of. `hold`: it is not sent but kept in the outbox, held (`held`): `releaseQueued` sends it and `editQueued` takes it back. */
  send: (draft: Draft, saved: string | null, replaces: number | null, hold: boolean): Promise<Sent> =>
    call<Exclude<Sent, { kind: "waiting" }> | { kind: "waiting"; why: Failure | null }>("send", { draft, saved, replaces, hold, language: language() }).then((r) =>
      r.kind === "waiting" ? { ...r, why: r.why && explain(r.why) } : r,
    ),
  outbox: () => call<Waiting[]>("outbox"),
  /** Sends what can be sent. `waiting`: why the mail of an account goes on waiting, by its address. */
  deliverOutbox: (): Promise<{ sent: number; waiting: Record<string, string> }> =>
    call<{ sent: number; waiting: [string, Failure][] }>("deliver_outbox").then((r) => ({
      sent: r.sent,
      waiting: Object.fromEntries(r.waiting.map(([account, why]) => [account, explain(why)])),
    })),
  /** Lets a held message go out with the next `deliverOutbox`. */
  releaseQueued: (id: number) => call<void>("release_queued", { id }),
  /** It stays in the outbox, held, until it is sent or dropped. */
  editQueued: (id: number) => call<OpenDraft<string | null>>("edit_queued", { id }),
  /** `draft`: its draft in Gmail goes too. */
  discardQueued: (id: number, draft: boolean) => call<void>("discard_queued", { id, draft }),
  /** Returns the id of the draft, which may not be `saved`. */
  saveDraft: (draft: Draft, saved: string | null) => call<string>("save_draft", { draft, saved, language: language() }),
  /** For good: it does not go to the trash. */
  deleteDraft: (account: string, id: string) => call<void>("delete_draft", { account, id }),
  /** The draft the message `id` belongs to. */
  openDraft: (account: string, id: string) => call<OpenDraft<string>>("open_draft", { account, id }),
  /** Saves it in Downloads and returns the file name. `index` `null`: the whole message, as `.eml`. */
  saveAttachment: (account: string, id: string, index: number | null) =>
    call<string>("save_attachment", { account, id, index }),
  removeAccount: (email: string) => call<void>("remove_account", { email }),
  /** `false`: done on the server, the local copy catches up with the next sync. */
  act: (account: string, id: string, action: Action, place: Place) => call<boolean>("act", { account, id, action, place }),
  moveTargets: (account: string) => call<Mailbox[]>("move_targets", { account }),
  /** The labels of the account, and how many of the conversations `ids` carry each one. */
  threadLabels: (account: string, ids: string[], place: Place) => call<{ labels: Label[]; create: boolean }>("thread_labels", { account, ids, place }),
  /** Returns its id. */
  createLabel: (account: string, name: string) => call<string>("create_label", { account, name }),
  /** `view`: the one of the label. */
  renameLabel: (view: string, name: string) => call<void>("rename_label", { view, name }),
  /** Not its messages. */
  deleteLabel: (view: string) => call<void>("delete_label", { view }),
  colorLabel: (view: string, color: string) => call<void>("color_label", { view, color }),
  /** Brings the photos of the contacts, or deletes them. Returns the accounts that did not give permission. */
  showPhotos: (on: boolean) => call<string[]>("show_photos", { on }),
  search: (query: string, remote: boolean): Promise<SearchResults> =>
    call<Omit<SearchResults, "notice"> & { notice: Failure | null }>("search", { query, remote }).then((r) => ({ ...r, notice: r.notice && explain(r.notice) })),
  /** Where each misspelled word starts and ends. */
  checkSpelling: (text: string, language: string) => call<[number, number][]>("check_spelling", { text, language }),
  suggestSpelling: (word: string, language: string) => call<string[]>("suggest_spelling", { word, language }),
  /** `typed`, a word as it was written, with its surest mistakes fixed. `null`: leave it. */
  correctSpelling: (typed: string, language: string) => call<string | null>("correct_spelling", { typed, language }),
  /** To the person's own dictionary, for every language. */
  addWord: (word: string) => call<void>("add_word", { word }),
  dictionaries: () => call<Dictionary[]>("dictionaries"),
  downloadDictionary: (code: string) => call<void>("download_dictionary", { code }),
  removeDictionary: (code: string) => call<void>("remove_dictionary", { code }),
  openLink: (url: string) => call<void>("open_link", { url }),
  /** The `mailto:` link that the system handed to Nido and the window has not read yet. */
  takeMailto: () => call<string | null>("take_mailto"),
  /** The message of the `.eml` file that the system handed to Nido and the window has not read yet. */
  takeFile: () => call<FileMessage | null>("take_file"),
  /** That message, with its remote pictures. */
  filePictures: (n: number) => call<Message>("file_pictures", { n }),
  saveFromFile: (n: number, index: number) => call<string>("save_from_file", { n, index }),
  /** Opens a page to print it. `null`: this system has only its own dialog. */
  printOpen: (html: string) => call<Printers | null>("print_open", { html }),
  /** Works out what it will look like, and resolves with how many pages it has. */
  printPreview: (n: number, landscape: boolean) => call<number>("print_preview", { n, landscape }),
  /** A page of the preview, from 0, as a `data:` address. */
  printPage: (n: number, page: number) => call<string>("print_page", { n, page }),
  /** Resolves with the name of the file if it is saved as a PDF. */
  printSend: (n: number, title: string, options: PrintOptions) => call<string | null>("print_send", { n, title, options }),
  printClose: (n: number) => call<void>("print_close", { n }),
  /** Windows: the page where the person makes Nido the program for `mailto:` links. */
  openDefaultApps: () => call<void>("open_default_apps"),
  cancelLogin: () => call<void>("cancel_login"),
  thread: (account: string, id: string, place: Place) => call<Message[]>("thread", { account, id, place }),
  messageBody: (account: string, id: string, images = false) =>
    call<Message>("message_body", { account, id, images }),
  replyRecipients: (account: string, id: string) => call<Recipients>("reply_recipients", { account, id }),
  accounts: () => call<string[]>("accounts"),
  /** Addresses of the account that match what is typed in a recipient field. */
  contacts: (account: string, text: string) => call<Contact[]>("contacts", { account, text }),
  /** Goes with the address on what the account sends; empty if it has none. */
  signatures: (account: string) => call<Signature[]>("signatures", { account }),
  /** `id`: `null` makes a new one. Returns its id. */
  saveSignature: (account: string, id: number | null, name: string, html: string) => call<number>("save_signature", { account, id, name, html }),
  deleteSignature: (account: string, id: number) => call<void>("delete_signature", { account, id }),
  signatureTemplates: (account: string) => call<SignatureTemplate[]>("signature_templates", { account }),
  /** Returns the id of the new design. */
  saveSignatureTemplate: (account: string, name: string, html: string) => call<number>("save_signature_template", { account, name, html }),
  deleteSignatureTemplate: (account: string, id: number) => call<void>("delete_signature_template", { account, id }),
  signatureImage: (account: string, id: number) => call<SignatureImage | null>("signature_image", { account, id }),
  /** `data`: the file in base64, which is checked on the other side; `null` takes the picture away. */
  setSignatureImage: (account: string, id: number, data: string | null) => call<void>("set_signature_image", { account, id, data }),
  /** `id`: `null` leaves the account without a default. */
  setDefaultSignature: (account: string, id: number | null) => call<void>("set_default_signature", { account, id }),
  senderName: (account: string) => call<string>("sender_name", { account }),
  /** Returns the name as it was kept. */
  setSenderName: (account: string, name: string) => call<string>("set_sender_name", { account, name }),
  addAccount: () => call<string>("add_account", { language: language() }),
  /** The ways to connect an account. The window offers what comes back, whatever it is. */
  providers: () => call<ProviderInfo[]>("providers"),
  /** The provider of each connected account, by address. */
  accountProviders: () => call<Record<string, string>>("account_providers"),
  downloaded: () => call<Record<string, number>>("downloaded"),
  /** Checks the password with the server, and keeps the account only if it takes it. */
  addImapAccount: (email: string, password: string, settings: ImapSettings) => call<string>("add_imap_account", { email, password, settings }),
  /** `false`: stopped with `stopSync`. */
  /** `connected`: the server has answered, for each account. */
  sync: (connected: () => void, notices: Notices) => call<boolean>("sync", { connected: new Channel<null>(connected), notices, language: language() }),
  /** The icon next to the clock. */
  trayIcon: (shown: boolean) => call<void>("tray_icon", { shown, language: language() }),
  /** Destroys this window; Rust goes on syncing and sending until the icon opens a new one. */
  goBackground: () => call<void>("go_background"),
  stopSync: () => call<void>("stop_sync"),
  views: () => call<UnifiedView[]>("views"),
  setViewOrder: (ids: string[]) => call<void>("set_view_order", { ids }),
  accountMailboxes: () => call<AccountBoxes[]>("account_mailboxes"),
  hiddenViews: () => call<string[]>("hidden_views"),
  setHiddenViews: (ids: string[]) => call<void>("set_hidden_views", { ids }),
  /** By their addresses, as `accountMailboxes` gives them. */
  setAccountOrder: (emails: string[]) => call<void>("set_account_order", { emails }),
  /** In the order kept for the view. */
  threads: (view: string, offset: number, filters: Filters) =>
    call<ThreadsPage>("threads", { view, offset, ...filters }),
  setSort: (view: string, sort: Sort) => call<void>("set_sort", { view, sort }),
};
