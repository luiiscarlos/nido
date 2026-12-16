import { invoke } from "@tauri-apps/api/core";

export interface View {
  id: string;
  name: string;
  unread: number;
}

export interface Thread {
  account: string;
  id: string;
  /** Id of the latest message. */
  message: string;
  from: string;
  subject: string;
  snippet: string;
  /** Unix seconds of the latest message. */
  date: number | null;
  messages: number;
  unread: number;
  starred: boolean;
}

export interface ThreadsPage {
  pinned: Thread[];
  threads: Thread[];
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
  date: number | null;
  subject: string;
  snippet: string;
  unread: boolean;
  text: string | null;
  /** Sanitised in Rust: safe to show inside a sandboxed frame, nothing else. */
  html: string | null;
  blockedImages: boolean;
  attachments: Attachment[];
}

export type Action =
  | { kind: "read" | "unread" | "star" | "unstar" | "archive" | "trash" | "pin" | "unpin" }
  | { kind: "move"; mailbox: string };

export interface Mailbox {
  id: string;
  name: string;
}

export interface SearchResults {
  threads: Thread[];
  notice: string | null;
}

export const api = {
  /** `false`: done on the server, the local copy catches up with the next sync. */
  act: (account: string, id: string, action: Action) => invoke<boolean>("act", { account, id, action }),
  moveTargets: (account: string) => invoke<Mailbox[]>("move_targets", { account }),
  search: (query: string, remote: boolean) => invoke<SearchResults>("search", { query, remote }),
  openLink: (url: string) => invoke<void>("open_link", { url }),
  cancelLogin: () => invoke<void>("cancel_login"),
  thread: (account: string, id: string) => invoke<Message[]>("thread", { account, id }),
  messageBody: (account: string, id: string, images = false) =>
    invoke<Message>("message_body", { account, id, images }),
  accounts: () => invoke<string[]>("accounts"),
  addAccount: () => invoke<string>("add_account"),
  sync: () => invoke<void>("sync"),
  views: () => invoke<View[]>("views"),
  threads: (view: string, offset: number) =>
    invoke<ThreadsPage>("threads", { view, offset }),
};
