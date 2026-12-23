# nido

A desktop email client for Windows and Linux, built with Rust and Tauri. Fast, ad-free, and your mail stays on your own computer, encrypted.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/nido-dark.png">
  <img alt="The main nido window: mailboxes on the left, the message list in the middle and an open message on the right" src=".github/assets/nido-light.png">
</picture>

> **In development.** Only Gmail accounts are supported for now. nido's Google app is not verified yet: Google shows a warning when you sign in and, for now, only accepts accounts that were added by hand.

## Features

**Mail**
- Several accounts at once, with unified mailboxes: all inboxes, unread, starred, to or Cc, attachments, today, sent, drafts, archive, trash and spam. Reorder or hide them as you like.
- Grouped conversations, pinned to the top or muted, so a busy thread doesn't come back to the inbox with every reply.
- Search all your mail, including offline in what has already been downloaded.
- Archive, star, label, move, mark as spam or read, and delete, also on several messages at once. You choose when a message is marked as read.

**Writing**
- Reply, reply all and forward (also as an attachment), with attachments and text formatting. Replies go to the address the message asks for.
- Drafts saved to Gmail as you type.
- Outbox: what you write offline is sent as soon as you're back online.
- Built-in spell checker in English and Spanish, with more languages to download. Your text never leaves your computer.

**Every day**
- Syncs on its own every minute and when you come back to the window.
- New-mail notifications, with buttons to mark the message as read or delete it.
- Closing the window keeps nido running in the background, with an icon next to the clock. It can also minimize or quit instead.
- Light and dark themes, reading pane on the right, at the bottom or hidden, the app in English or Spanish, and 24- or 12-hour time.

What changed in each version is in the [changelog](CHANGELOG.md).

## Privacy

- Your mail is stored in an **encrypted** database on your computer. nido creates the key the first time it starts and keeps it in the system's credential store: there is no password to remember.
- Account access tokens go to that same store, never to a file.
- nido talks directly to Gmail. There are no nido servers in between, no analytics and no ads.
- Remote images in messages are blocked until you ask for them, and opening a link always asks first. The HTML of each message is shown isolated from the rest of the app.

## Download

Installers are on the [Releases](../../releases) page. Each version lists the systems it is available for:

| System | File |
|---|---|
| Windows 10 or 11, 64-bit (almost every PC) | `Nido_<version>_x64-setup.exe` |
| Windows, 32-bit | `Nido_<version>_x86-setup.exe` |
| Debian 12, Ubuntu 22.04 or later, 64-bit | `Nido_<version>_amd64.deb` |

- **Windows:** the installer is not signed, so SmartScreen will warn you. Click *More info → Run anyway*.
- **Linux:** install it with `sudo apt install ./Nido_<version>_amd64.deb`. You need a credential store (GNOME Keyring or KWallet, which most desktops already include). On GNOME, the icon next to the clock needs the *AppIndicator* extension.

`SHA256SUMS.txt` lets you check that the download is not corrupted.

## Building from source

### Requirements

- Stable [Rust](https://rustup.rs) and [Node.js](https://nodejs.org) 24.
- **Windows:** the Visual Studio Build Tools (with "Desktop development with C++") and [Strawberry Perl](https://strawberryperl.com), which is needed to build the database encryption. The Perl that ships with Git will not work.
- **Linux (Debian or Ubuntu):**
  ```sh
  sudo apt install build-essential libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev
  ```

### Google credentials

nido needs its own Google OAuth client; the repository does not include one.

1. In [Google Cloud](https://console.cloud.google.com), create a project and enable the **Gmail API**.
2. Set up the consent screen (*External* type), add your account as a test user and add the scope `https://www.googleapis.com/auth/gmail.modify`.
3. Create an **OAuth client ID** of type *Desktop app*.
4. Put the ID and the secret in the `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` variables. They are embedded at build time and never stored in any file in the repository.

In testing mode, Google signs you out every 7 days.

### Run

```sh
cd ui
npm ci
GOOGLE_CLIENT_ID=… GOOGLE_CLIENT_SECRET=… npm run tauri -- dev --config tauri/tauri.dev.conf.json
```

This opens the app with hot reload. `tauri.dev.conf.json` gives it its own data (`app.nido.dev`), separate from an installed nido.

To build an installer, from the root of the repository and with the same variables:

```sh
node ui/node_modules/@tauri-apps/cli/tauri.js build
```

It ends up in `target/release/bundle/`.

### Check

```sh
cargo fmt --all
cargo lint               # clippy, same as CI
cargo test --workspace
```

The tests use neither the network nor credentials.

There is also a command-line program to use the core without a window, for example `cargo run -p nido-cli -- login` or `cargo run -p nido-cli -- sync`. It is meant for testing, not for everyday use.

## How it's built

- `crates/`: the core, with a hexagonal architecture. `domain` (model and ports), `app` (use cases) and the adapters `mail` (MIME), `store` (database encrypted with SQLCipher), `auth` (OAuth and credential store), `gmail` (Gmail API) and `spell` (spell checker). `cli` is the command-line program.
- `tauri/` and `ui/`: the desktop app. Tauri outside; React, TypeScript and Tailwind inside.
- `.docs/plan/`: the work plans, and `.docs/QUEUE.md`, the task queue (in Spanish).
- `CLAUDE.md`: the project rules (branches, commits and conventions, in Spanish).

Adding another mail provider should only take a new crate, without touching the core.

## Contributing

Bug reports and ideas are welcome as issues. **Pull requests are not accepted without a copyright assignment agreement signed beforehand.** The details are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

If you find a security issue, don't open an issue: report it privately as explained in [SECURITY.md](SECURITY.md).

## License

nido's code is released under the [Mozilla Public License 2.0](LICENSE): you can use, study and modify it, and if you distribute changes to its files, you must publish them under the same license. Third-party dependencies keep their own licenses; their notices can be read in the app, under *Settings → About*.

The name "nido" and its logo are not covered by the license: they may not be used to identify another product or a modified version.
