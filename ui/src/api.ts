import { invoke } from "@tauri-apps/api/core";

export interface View {
  id: string;
  name: string;
  unread: number;
}

export interface Thread {
  account: string;
  id: string;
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
  attachments: Attachment[];
}

export const api = {
  thread: (account: string, id: string) => invoke<Message[]>("thread", { account, id }),
  messageBody: (account: string, id: string) => invoke<Message>("message_body", { account, id }),
  accounts: () => invoke<string[]>("accounts"),
  addAccount: () => invoke<string>("add_account"),
  sync: () => invoke<void>("sync"),
  views: () => invoke<View[]>("views"),
  threads: (view: string, offset: number) =>
    invoke<ThreadsPage>("threads", { view, offset }),
};
