import path from 'path';
import fs from 'fs';
import { pathToFileURL } from 'url';

import { localized } from 'mailspring-exports';
import { escapeHTML } from 'underscore.string';

const { app, BrowserWindow, shell } = require('@electron/remote');

export default class PrintWindow {
  browserWin: Electron.BrowserWindow;
  tmpFile: string;
  pdfFile: string;

  constructor({ subject, participants, styleTags, htmlContent, printMessages }) {
    // The window stays hidden: print.js rebuilds the messages on load, the page
    // becomes a PDF and the system PDF viewer shows it. Electron has no print
    // preview of its own and Windows 11's dialog can't draw one for Win32 apps.
    const tmp = app.getPath('temp');
    const tmpMessagesPath = path.join(tmp, 'print.messages.js');

    const scriptPath = path.join(__dirname, '..', 'static', 'print.js');
    const stylesPath = path.join(__dirname, '..', 'static', 'print-styles.css');
    const participantsHtml = participants
      .map((part) => {
        const label = part.name ? `${part.name} <${part.email}>` : part.email;
        return `<li class="participant">${escapeHTML(label)}</li>`;
      })
      .join('');

    const content = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta http-equiv="Content-Security-Policy" content="default-src * mailspring:; frame-src 'none'; script-src 'self' chrome-extension://react-developer-tools; style-src * 'unsafe-inline' mailspring:; img-src * data: mailspring: file:; object-src none; media-src none; manifest-src none;">
          <meta charset="utf-8">
          <title>${escapeHTML(subject)}</title>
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
    const fileName =
      subject
        .replace(/[\\/:*?"<>|]/g, '')
        .trim()
        .slice(0, 100) || 'Print';
    this.pdfFile = path.join(tmp, `${fileName}.pdf`);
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
    const contents = this.browserWin.webContents;
    // did-finish-load waits for the message images, so they are in the PDF.
    contents.once('did-finish-load', async () => {
      try {
        const data = await contents.printToPDF({ pageSize: 'A4', printBackground: true });
        fs.writeFileSync(this.pdfFile, data);
        const error = await shell.openPath(this.pdfFile);
        if (error) throw new Error(error);
      } catch (err) {
        AppEnv.showErrorDialog({
          title: localized('Save as PDF Failed'),
          message: localized(
            'Mailspring could not generate the PDF. Please try again. If the problem persists, try printing to a PDF printer instead.\n\nError: %@',
            err.message
          ),
        });
      } finally {
        this.browserWin.destroy();
      }
    });
    contents.loadURL(pathToFileURL(this.tmpFile).href);
  }
}
