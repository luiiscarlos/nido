import { EventEmitter } from 'events';
import { nativeTheme } from 'electron';

export default class SystemDarkModeWatcher extends EventEmitter {
  private _darkMode = !!nativeTheme.shouldUseDarkColors;

  constructor() {
    super();
    nativeTheme.on('updated', () => {
      const next = !!nativeTheme.shouldUseDarkColors;
      if (next !== this._darkMode) {
        this._darkMode = next;
        this.emit('dark-mode-change', this._darkMode);
      }
    });
  }

  getDarkMode(): boolean {
    return this._darkMode;
  }
}
