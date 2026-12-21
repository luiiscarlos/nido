import { invoke } from "@tauri-apps/api/core";
import { explain, type Failure } from "./errors";

/** The views whose messages the others leave out: reading and acting there only reaches what is in them. */
export type Place = "trash" | "spam" | null;

export interface View {
  id: string;
  name: string;
  unread: number;
  place: Place;
}

/** A view of all the accounts. They come in the order the person chose. */
export interface UnifiedView extends View {
  /** Its place in the default order. */
  rank: number;
}

export interface AccountBoxes {
  email: string;
  /** `id` is the view id the list asks for (`mb:<account>/<mailbox>`). */
  boxes: View[];
}

/** Whether a conversation is in the inbox, archived, or neither (only sent mail or drafts). */
export type Filed = "inbox" | "archive" | null;

export interface Thread {
  account: string;
  id: string;
  /** Id of the latest message. */
  message: string;
  from: string;
  /** Address of the other side of the conversation; may be empty. */
  address: string;
  subject: string;
  snippet: string;
  /** Unix seconds of the latest message. */
  date: number | null;
  messages: number;
  unread: number;
  starred: boolean;
  filed: Filed;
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

export interface Message {
  id: string;
  from: string;
  to: string[];
  /** Who a plain reply goes to: in a message of one's own, the people it was sent to. */
  replyTo: string;
  /** Who a reply to everyone goes to; `null` if it is the same as a plain reply. */
  replyAll: { to: string; cc: string } | null;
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

export type Action =
  | { kind: "read" | "unread" | "star" | "unstar" | "archive" | "trash" | "spam" | "restore" | "pin" | "unpin" }
  | { kind: "move"; mailbox: string }
  | { kind: "label"; mailbox: string; on: boolean };

export interface Mailbox {
  id: string;
  name: string;
}

export interface Label extends Mailbox {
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
  subject: string;
  text: string;
  files: { name: string; contentType: string; data: string }[];
}

/** A command. It fails with the text to show. */
const call = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  invoke<T>(command, args).catch((e) => {
    throw explain(e);
  });

export const api = {
  /** `saved`: id of the draft it finishes. `false`: that draft is gone and nothing was sent. */
  send: (draft: Draft, saved: string | null) => call<boolean>("send", { draft, saved }),
  /** Returns the id of the draft, which may not be `saved`. */
  saveDraft: (draft: Draft, saved: string | null) => call<string>("save_draft", { draft, saved }),
  /** For good: it does not go to the trash. */
  deleteDraft: (account: string, id: string) => call<void>("delete_draft", { account, id }),
  /** The draft the message `id` belongs to. `formatted`: saving it keeps only the text. */
  openDraft: (account: string, id: string) =>
    call<{ id: string; formatted: boolean; draft: Draft }>("open_draft", { account, id }),
  /** Saves it in Downloads and returns the file name. */
  saveAttachment: (account: string, id: string, index: number) =>
    call<string>("save_attachment", { account, id, index }),
  removeAccount: (email: string) => call<void>("remove_account", { email }),
  /** `false`: done on the server, the local copy catches up with the next sync. */
  act: (account: string, id: string, action: Action, place: Place) => call<boolean>("act", { account, id, action, place }),
  moveTargets: (account: string) => call<Mailbox[]>("move_targets", { account }),
  /** The labels of the account, and how many of the conversations `ids` carry each one. */
  threadLabels: (account: string, ids: string[], place: Place) => call<Label[]>("thread_labels", { account, ids, place }),
  search: (query: string, remote: boolean): Promise<SearchResults> =>
    call<Omit<SearchResults, "notice"> & { notice: Failure | null }>("search", { query, remote }).then((r) => ({ ...r, notice: r.notice && explain(r.notice) })),
  openLink: (url: string) => call<void>("open_link", { url }),
  cancelLogin: () => call<void>("cancel_login"),
  thread: (account: string, id: string, place: Place) => call<Message[]>("thread", { account, id, place }),
  messageBody: (account: string, id: string, images = false) =>
    call<Message>("message_body", { account, id, images }),
  accounts: () => call<string[]>("accounts"),
  /** Goes with the address on what the account sends; empty if it has none. */
  senderName: (account: string) => call<string>("sender_name", { account }),
  /** Returns the name as it was kept. */
  setSenderName: (account: string, name: string) => call<string>("set_sender_name", { account, name }),
  addAccount: () => call<string>("add_account"),
  /** `false`: stopped with `stopSync`. */
  sync: () => call<boolean>("sync"),
  stopSync: () => call<void>("stop_sync"),
  views: () => call<UnifiedView[]>("views"),
  setViewOrder: (ids: string[]) => call<void>("set_view_order", { ids }),
  accountMailboxes: () => call<AccountBoxes[]>("account_mailboxes"),
  hiddenViews: () => call<string[]>("hidden_views"),
  setHiddenViews: (ids: string[]) => call<void>("set_hidden_views", { ids }),
  /** In the order kept for the view. */
  threads: (view: string, offset: number, filters: Filters) =>
    call<ThreadsPage>("threads", { view, offset, ...filters }),
  setSort: (view: string, sort: Sort) => call<void>("set_sort", { view, sort }),
};
