// Writes `public/licenses.txt`: the notices of everything that ships inside the app. Runs on every
// build, so it is never out of date, and fails if a dependency has no licence text.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ui = dirname(fileURLToPath(import.meta.url));
const repo = dirname(ui);
const run = (command, ...args) => execFileSync(command, args, { cwd: repo, encoding: "utf8", maxBuffer: 1 << 28 });

/** The licence files of a package, also those of the code it carries inside. */
function filesIn(dir, all = false) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : filesIn(path, /^licen[cs]es$/i.test(entry.name));
    const named = /^((un)?licen[cs]e|copying|copyright|notice)/i.test(entry.name) && !/\.(rs|[cm]?[jt]s|json|map|html|py|h|c)$/i.test(entry.name);
    return all || named ? [path] : [];
  });
}

const shipped = [];

// The crates that end up in the app, without what only builds or tests it. The `-src` ones are
// build dependencies, but the C they carry is compiled into the app.
// The system the app is built for: Tauri says it when it builds an installer.
const platform = process.env.TAURI_ENV_TARGET_TRIPLE ?? /^host: (.+)$/m.exec(run("rustc", "-vV"))[1];
const { packages, resolve } = JSON.parse(run("cargo", "metadata", "--locked", "--format-version", "1", "--filter-platform", platform));
const crates = new Map(packages.map((p) => [p.id, p]));
const nodes = new Map(resolve.nodes.map((n) => [n.id, n]));
const reached = new Set();
const pending = [packages.find((p) => p.name === "nido-desktop").id];
while (pending.length > 0) {
  const id = pending.pop();
  if (reached.has(id)) continue;
  reached.add(id);
  for (const dep of nodes.get(id).deps) {
    const carried = crates.get(dep.pkg).name.endsWith("-src");
    if (dep.dep_kinds.some((k) => k.kind === null || (carried && k.kind === "build"))) pending.push(dep.pkg);
  }
}
const dirOf = (name) => {
  const id = [...reached].find((x) => crates.get(x).name === name);
  if (!id) throw new Error(`licenses: the crate ${name} is gone, and its licence stands in for another's`);
  return dirname(crates.get(id).manifest_path);
};
// Published without the text: the same one from its project, or from another crate under it.
const missing = {
  "alloc-stdlib": () => filesIn(dirOf("alloc-no-stdlib")),
  dlopen2: () => [join(ui, "licenses/dlopen2.txt")],
  dlopen2_derive: () => [join(ui, "licenses/dlopen2.txt")],
  "libappindicator-sys": () => filesIn(dirOf("libappindicator")),
  selectors: () => filesIn(dirOf("cssparser")),
  "stop-token": () => [join(ui, "licenses/stop-token.txt")],
  "webview2-com": () => [join(ui, "licenses/webview2-com.txt")],
  "webview2-com-macros": () => [join(ui, "licenses/webview2-com.txt")],
  "webview2-com-sys": () => [join(ui, "licenses/webview2-com.txt"), join(ui, "licenses/webview2-loader.txt")],
};
for (const id of reached) {
  const { name, version, license, source, manifest_path } = crates.get(id);
  if (source === null) continue;
  const own = filesIn(dirname(manifest_path));
  shipped.push({ name, version, license, url: `https://crates.io/crates/${name}/${version}`, files: own.length > 0 ? own : (missing[name]?.() ?? []) });
}
shipped.push({ name: "Rust standard library", version: "", license: "MIT OR Apache-2.0", url: "https://github.com/rust-lang/rust", files: filesIn(dirOf("libc")) });
// A plug-in of the Windows installer.
if (platform.includes("windows")) shipped.push({ name: "nsis_tauri_utils", version: "", license: "MIT", url: "https://github.com/tauri-apps/nsis-tauri-utils", files: [join(ui, "licenses/nsis-tauri-utils.txt")] });

// The packages of the window. Tailwind only builds it, but leaves styles of its own in it.
const { packages: installed } = JSON.parse(readFileSync(join(ui, "package-lock.json"), "utf8"));
for (const [path, p] of Object.entries(installed)) {
  if (path === "" || ((p.dev || p.devOptional) && path !== "node_modules/tailwindcss")) continue;
  const name = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
  shipped.push({ name, version: p.version, license: p.license, url: `https://www.npmjs.com/package/${name}/v/${p.version}`, files: filesIn(join(ui, path)) });
}

// The Spanish one offers the MPL 1.1 or any later version, and does not carry its text.
const dictionaries = { en: ["MIT AND BSD", []], es: ["MPL-2.0", filesIn(dirOf("cssparser"))] };
for (const [code, [license, text]] of Object.entries(dictionaries)) {
  const own = join(repo, `crates/spell/dictionaries/${code}.LICENSE`);
  shipped.push({ name: `Dictionary: ${code}`, version: "", license, url: `https://www.npmjs.com/package/dictionary-${code}`, files: [own, ...text] });
}

const bare = shipped.filter((p) => p.files.length === 0).map((p) => `${p.name} ${p.version} (${p.license})`);
if (bare.length > 0) throw new Error(`licenses: no licence text, add it to \`missing\`: ${bare.join(", ")}`);

// Each text once, with everything under it.
const texts = new Map();
for (const p of shipped.sort((a, b) => a.name.localeCompare(b.name, "en"))) {
  const line = `${`${p.name} ${p.version}`.trim()} (${p.license}) ${p.url}`;
  for (const file of p.files) {
    const text = readFileSync(file, "utf8").replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").trim();
    if (text === "") throw new Error(`licenses: empty text in ${p.name}`);
    const key = text.replace(/\s+/g, " ");
    const known = texts.get(key) ?? { text, lines: new Set() };
    known.lines.add(line);
    texts.set(key, known);
  }
}
const rule = "=".repeat(80);
const sections = [...texts.values()].map(({ text, lines }) => `${rule}\n${[...lines].join("\n")}\n${rule}\n\n${text}\n`);
mkdirSync(join(ui, "public"), { recursive: true });
writeFileSync(
  join(ui, "public/licenses.txt"),
  `Nido includes the following third-party software. Each notice applies only to the components listed above it; their source code is at the addresses given. Where a component offers a choice of licences that includes the GPL or the LGPL, Nido uses it under one of the others.\n\n${sections.join("\n\n")}`,
);
console.log(`licenses: ${shipped.length} components, ${texts.size} texts`);
