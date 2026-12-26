// What closing the window does. Closing it for real goes through the same checks from the button
// and from the icon next to the clock: a draft to save, mail still to be sent.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { api } from "./api";
import { currentClosing } from "./preferences";

let quitting = false;
/** Without the icon nothing would bring a hidden window back. */
let icon = false;

export const putIcon = async (shown: boolean) => {
  icon = false;
  await api.trayIcon(shown);
  icon = shown;
};

/** What has to be kept before the window is destroyed: the composer's draft. */
let beforeGoing: (() => Promise<unknown>) | null = null;
export const keepBeforeGoing = (keep: (() => Promise<unknown>) | null) => { beforeGoing = keep; };

/** `true` if the window is only hidden or minimized, and then nothing else has to be done. */
export const stays = (event: { preventDefault: () => void }) => {
  const choice = currentClosing();
  if (quitting || choice === "quit") return false;
  event.preventDefault();
  const window = getCurrentWindow();
  if (choice === "minimize" || !icon) void window.minimize();
  // Destroying the window loses what is not saved: if it cannot be, it only minimizes.
  else void (beforeGoing?.() ?? Promise.resolve()).then(() => api.goBackground(), () => window.minimize());
  return true;
};

export const quit = () => {
  // Already on it: a second request would not wait for the draft to be saved.
  if (quitting) return;
  quitting = true;
  void getCurrentWindow().close();
};

/** Something keeps nido from closing: it has to be seen. */
export const held = async () => {
  if (!quitting) return;
  quitting = false;
  const window = getCurrentWindow();
  await window.show();
  await window.unminimize();
  await window.setFocus();
};
