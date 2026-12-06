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
  const render = async (size, source = svg) => {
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
      img.src = 'data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}';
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

  // System tray: the bird's facets in one ink at three opacities; a dot marks new or unread mail
  // in the same colors the tray used before. Windows reads the .ico (one frame per display scale).
  const tray = (fill, dot) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="6 6 52 52" width="1024" height="1024">
    <path d="M8 46l26-27 6 27z" fill="${fill}"/>
    <path d="M34 19l22 12-16 15z" fill="${fill}" opacity=".72"/>
    <path d="M8 46h32l-13 7z" fill="${fill}" opacity=".45"/>
    <path d="M34 19l5-8 3 9z" fill="${fill}"/>
    <path d="M39 11l8 2-5 3.5z" fill="${fill}" opacity=".45"/>
    ${dot ? `<circle cx="47" cy="47" r="11" fill="${dot}"/>` : ''}
  </svg>`;
  const INK = '#1d1c19';
  const IVORY = '#eeeae0';
  const variants = {
    'MenuItem-Inbox-Zero': tray(INK),
    'MenuItem-Inbox-Zero-dark': tray(IVORY),
    'MenuItem-Inbox-Full': tray(INK),
    'MenuItem-Inbox-Full-dark': tray(IVORY),
    'MenuItem-Inbox-Full-NewItems': tray(INK, '#f63d60'),
    'MenuItem-Inbox-Full-NewItems-dark': tray(IVORY, '#f63d8d'),
    'MenuItem-Inbox-Full-UnreadItems': tray(INK, '#096ee6'),
    'MenuItem-Inbox-Full-UnreadItems-dark': tray(IVORY, '#36c5f0'),
  };
  const trayDir = (p) => res('internal_packages', 'system-tray', 'assets', p);
  for (const [name, glyph] of Object.entries(variants)) {
    const frames = [];
    for (const s of [16, 20, 24, 28, 32, 40, 48, 64]) frames.push(await render(s, glyph));
    const at = (s) => frames.find((f) => f.size === s).data;
    fs.writeFileSync(path.join(trayDir('win32'), `${name}.ico`), ico(frames));
    fs.writeFileSync(path.join(trayDir('win32'), `${name}.png`), at(16));
    fs.writeFileSync(path.join(trayDir('win32'), `${name}@2x.png`), at(32));
    fs.writeFileSync(path.join(trayDir('linux'), `${name}.png`), at(32));
  }
  // macOS: black Template images are recolored by the menu bar; the colored states are not.
  const mac = {
    'MenuItem-Inbox-Zero-Template': tray('#000'),
    'MenuItem-Inbox-Full-Template': tray('#000'),
    'MenuItem-Inbox-Full-NewItems': tray('#000', '#f63d60'),
    'MenuItem-Inbox-Full-UnreadItems': tray('#000', '#096ee6'),
  };
  for (const [name, glyph] of Object.entries(mac)) {
    fs.writeFileSync(path.join(trayDir('darwin'), `${name}.png`), (await render(16, glyph)).data);
    fs.writeFileSync(path.join(trayDir('darwin'), `${name}@2x.png`), (await render(32, glyph)).data);
  }
  console.log('Iconos de bandeja generados:', Object.keys(variants).length, '+ macOS');
  app.quit();
});
