import React from 'react';

// Windows only: the native caption buttons come from titleBarOverlay (mailspring-window.ts).
// This strip paints the app icon and the centered name, makes the window draggable and
// keeps the caption buttons in the theme's colors.
function syncOverlayColors() {
  const style = getComputedStyle(document.body);
  // The overlay is measured in unzoomed pixels while the strip follows the interface zoom
  // (core.workspace.interfaceZoom), so its height is the strip's rendered height minus the
  // strip's 1px border; otherwise the buttons paint over that border.
  const strip = document.querySelector('.window-titlebar');
  const height = strip
    ? Math.floor(
        strip.getBoundingClientRect().height * require('electron').webFrame.getZoomFactor()
      ) - 1
    : undefined;
  try {
    require('@electron/remote')
      .getCurrentWindow()
      .setTitleBarOverlay({
        color: style.getPropertyValue('--nido-titlebar-bg').trim(),
        symbolColor: style.getPropertyValue('--nido-titlebar-fg').trim(),
        height,
      });
  } catch (err) {
    // Windows created with a native frame have no overlay to recolor.
  }
}

export default function WindowTitlebar() {
  React.useEffect(() => {
    syncOverlayColors();
    // The interface zoom is applied after the first render.
    const settle = setTimeout(syncOverlayColors, 500);
    window.addEventListener('resize', syncOverlayColors);
    const sub = AppEnv.themes.onDidChangeActiveThemes(() => setTimeout(syncOverlayColors, 50));
    return () => {
      clearTimeout(settle);
      window.removeEventListener('resize', syncOverlayColors);
      sub.dispose();
    };
  }, []);

  return (
    <div className="window-titlebar">
      <span className="window-titlebar-icon" aria-hidden="true" />
      <span className="window-titlebar-name">Nido</span>
    </div>
  );
}
