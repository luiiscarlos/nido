// Regenerates Nido's app icons from design/icono/nido.svg.
// Run with the project's Electron (it rasterizes the SVG in a hidden window):
//   ./node_modules/.bin/electron design/icono/generar-iconos.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
const svg = fs.readFileSync(path.join(__dirname, 'nido.svg'), 'utf8');
const res = (...p) => path.join(root, 'app', ...p);

// ICO with PNG-compressed entries (supported by Windows Vista and later).
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, e);
    head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

// ICNS with PNG entries (macOS 10.7+): ic11/ic12 are the @2x 16/32, ic07–ic10 128–1024.
function icns(entries) {
  const chunks = entries.map(([type, { data }]) => {
    const h = Buffer.alloc(8);
    h.write(type, 0, 'ascii');
    h.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([h, data]);
  });
  const body = Buffer.concat(chunks);
  const h = Buffer.alloc(8);
  h.write('icns', 0, 'ascii');
  h.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([h, body]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html,<canvas></canvas>');
  const render = async (size) => {
    const url = await win.webContents.executeJavaScript(`new Promise((ok) => {
      const img = new Image();
      img.onload = () => {
        const c = document.querySelector('canvas');
        c.width = c.height = ${size};
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.clearRect(0, 0, ${size}, ${size});
        g.drawImage(img, 0, 0, ${size}, ${size});
        ok(c.toDataURL('image/png'));
      };
      img.src = 'data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}';
    })`);
    return { size, data: Buffer.from(url.split(',')[1], 'base64') };
  };
  const sizes = [16, 20, 24, 32, 40, 48, 64, 75, 96, 128, 150, 256, 512, 1024];
  const png = {};
  for (const s of sizes) png[s] = await render(s);

  const pick = (list) => list.map((s) => png[s]);
  fs.writeFileSync(res('build', 'resources', 'win', 'mailspring-square.ico'), ico(pick([16, 24, 32, 40, 48, 64, 96, 128, 256])));
  fs.writeFileSync(res('build', 'resources', 'win', 'mailspring.ico'), ico(pick([16, 32, 48, 64, 128, 256])));
  fs.writeFileSync(res('build', 'resources', 'win', 'mailspring-75px.png'), png[75].data);
  fs.writeFileSync(res('build', 'resources', 'win', 'mailspring-150px.png'), png[150].data);
  fs.writeFileSync(res('static', 'images', 'mailspring.png'), png[512].data);
  for (const s of [16, 32, 64, 128, 256, 512]) {
    fs.writeFileSync(res('build', 'resources', 'linux', 'icons', `${s}.png`), png[s].data);
  }
  fs.writeFileSync(
    res('build', 'resources', 'mac', 'mailspring.icns'),
    icns([['ic11', png[32]], ['ic12', png[64]], ['ic07', png[128]], ['ic13', png[256]], ['ic08', png[256]], ['ic14', png[512]], ['ic09', png[512]], ['ic10', png[1024]]])
  );
  fs.writeFileSync(path.join(__dirname, 'nido-1024.png'), png[1024].data);
  console.log('Iconos generados:', sizes.join(', '));
  app.quit();
});
