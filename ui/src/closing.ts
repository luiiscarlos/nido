// What closing the window does. Closing it for real goes through the same checks from the button
// and from the icon next to the clock: a draft to save, mail still to be sent.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { currentClosing } from "./preferences";

let quitting = false;

/** `true` if the window is only hidden or minimized, and then nothing else has to be done. */
export const stays = (event: { preventDefault: () => void }) => {
  const choice = currentClosing();
  if (quitting || choice === "quit") return false;
  event.preventDefault();
  const window = getCurrentWindow();
  void (choice === "minimize" ? window.minimize() : window.hide());
  return true;
};

export const quit = () => {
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
