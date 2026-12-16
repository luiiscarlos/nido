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

export const api = {
  views: () => invoke<View[]>("views"),
  threads: (view: string, offset: number) =>
    invoke<ThreadsPage>("threads", { view, offset }),
};
