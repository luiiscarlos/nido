import path from 'path';
import fs from 'fs';
import { pathToFileURL } from 'url';

import { localized } from 'mailspring-exports';
import { escapeHTML } from 'underscore.string';

const { app, BrowserWindow } = require('@electron/remote');

export default class PrintWindow {
  browserWin: Electron.BrowserWindow;
  tmpFile: string;

  constructor({ subject, participants, styleTags, htmlContent, printMessages }) {
    // The window stays hidden: print.js rebuilds the messages on load and then
    // the system print dialog is the only thing the user sees.
    const tmp = app.getPath('temp');
    const tmpMessagesPath = path.join(tmp, 'print.messages.js');

    const scriptPath = path.join(__dirname, '..', 'static', 'print.js');
    const stylesPath = path.join(__dirname, '..', 'static', 'print-styles.css');
    const participantsHtml = participants
      .map((part) => {
        return `<li class="participant"><span>
          ${escapeHTML(part.name || '')} &lt;${escapeHTML(part.email)}&gt;
        </span></li>`;
      })
      .join('');

    const content = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta http-equiv="Content-Security-Policy" content="default-src * mailspring:; frame-src 'none'; script-src 'self' chrome-extension://react-developer-tools; style-src * 'unsafe-inline' mailspring:; img-src * data: mailspring: file:; object-src none; media-src none; manifest-src none;">
          <meta charset="utf-8">
          ${styleTags}
          <link rel="stylesheet" type="text/css" href="${pathToFileURL(stylesPath).href}">
        </head>
        <body>
          <h1 class="print-subject">${escapeHTML(subject)}</h1>
          <div class="print-participants">
            <ul>
              ${participantsHtml}
            </ul>
          </div>
          ${htmlContent}
          <script type="text/javascript" src="${pathToFileURL(tmpMessagesPath).href}"></script>
          <script type="text/javascript" src="${pathToFileURL(scriptPath).href}"></script>
        </body>
      </html>
    `;

    this.tmpFile = path.join(tmp, 'print.html');
    this.browserWin = new BrowserWindow({
      show: false,
      title: `${localized('Print')} - ${subject}`,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    this.browserWin.removeMenu();
    fs.writeFileSync(tmpMessagesPath, `window.printMessages = ${printMessages}`);
    fs.writeFileSync(this.tmpFile, content);
  }

  load() {
    // did-finish-load waits for the message images, so they are on the page.
    this.browserWin.webContents.once('did-finish-load', () => {
      this.browserWin.webContents.print({}, () => this.browserWin.destroy());
    });
    this.browserWin.loadURL(pathToFileURL(this.tmpFile).href);
  }
}
