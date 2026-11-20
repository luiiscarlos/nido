import React from 'react';

// Windows only: the native caption buttons come from titleBarOverlay (mailspring-window.ts).
// This strip paints the app icon and the centered name, makes the window draggable and
// keeps the caption buttons in the theme's colors.
function syncOverlayColors() {
  const style = getComputedStyle(document.body);
  try {
    require('@electron/remote')
      .getCurrentWindow()
      .setTitleBarOverlay({
        color: style.getPropertyValue('--nido-titlebar-bg').trim(),
        symbolColor: style.getPropertyValue('--nido-titlebar-fg').trim(),
      });
  } catch (err) {
    // Windows created with a native frame have no overlay to recolor.
  }
}

export default function WindowTitlebar() {
  React.useEffect(() => {
    syncOverlayColors();
    const sub = AppEnv.themes.onDidChangeActiveThemes(() => setTimeout(syncOverlayColors, 50));
    return () => sub.dispose();
  }, []);

  return (
    <div className="window-titlebar">
      <span className="window-titlebar-icon" aria-hidden="true" />
      <span className="window-titlebar-name">Nido</span>
    </div>
  );
}
