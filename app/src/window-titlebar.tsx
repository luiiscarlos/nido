import React from 'react';
import { WorkspaceStore } from 'mailspring-exports';

// The mail band's height (workspace.less): the caption buttons share the right column's
// first row.
const CAPTION_ROW_HEIGHT = 52;

// Windows only: there is no title bar; the native caption buttons come from titleBarOverlay
// (mailspring-window.ts) and float at the window's top right. They take the color of
// whatever sits under them, which changes with the view and the theme.
function syncOverlay() {
  // The overlay is measured in unzoomed pixels while the page follows the interface zoom
  // (core.workspace.interfaceZoom).
  const zoom = require('electron').webFrame.getZoomFactor();
  const under = document
    .elementsFromPoint(window.innerWidth - 1, 1)
    .map((el) => getComputedStyle(el).backgroundColor)
    .find((c) => c && c !== 'transparent' && c !== 'rgba(0, 0, 0, 0)');
  try {
    require('@electron/remote')
      .getCurrentWindow()
      .setTitleBarOverlay({
        color: under || getComputedStyle(document.body).backgroundColor,
        symbolColor: getComputedStyle(document.body).color,
        // Stops above the band's 1px bottom border so the line runs under the buttons too.
        height: Math.floor((CAPTION_ROW_HEIGHT - 1) * zoom),
      });
  } catch (err) {
    // Windows created with a native frame have no overlay to recolor.
  }
}

export default function WindowTitlebar() {
  React.useEffect(() => {
    syncOverlay();
    // The interface zoom is applied after the first render.
    const settle = setTimeout(syncOverlay, 500);
    const later = () => setTimeout(syncOverlay, 50);
    window.addEventListener('resize', syncOverlay);
    const unlisten = WorkspaceStore.listen(later);
    const sub = AppEnv.themes.onDidChangeActiveThemes(later);
    return () => {
      clearTimeout(settle);
      window.removeEventListener('resize', syncOverlay);
      unlisten();
      sub.dispose();
    };
  }, []);

  return null;
}
