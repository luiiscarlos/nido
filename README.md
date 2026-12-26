<p align="center">
  <img src="ui/src/nido.svg" width="96" height="96" alt="Nido logo">
</p>

<h1 align="center">Nido</h1>

<p align="center">
  A fast, private desktop email client for Windows and Linux, written in Rust.
</p>

<p align="center">
  <a href="../../releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/luiiscarlos/nido?style=flat-square&color=3d3b36&label=release"></a>
  <a href="LICENSE"><img alt="License: MPL-2.0" src="https://img.shields.io/badge/license-MPL--2.0-3d3b36?style=flat-square"></a>
  <img alt="Platforms: Windows and Linux" src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-3d3b36?style=flat-square">
  <img alt="Built with Rust" src="https://img.shields.io/badge/Rust-2024_edition-3d3b36?style=flat-square&logo=rust">
  <img alt="Built with Tauri 2" src="https://img.shields.io/badge/Tauri-2-3d3b36?style=flat-square&logo=tauri">
</p>

<p align="center">
  <a href="#download">Download</a> ·
  <a href="#features">Features</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#providers">Providers</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#building-from-source">Build</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="SECURITY.md">Security</a>
</p>

<p align="center">
  <img src=".github/assets/nido-dark.png#gh-dark-mode-only" width="880" alt="The main Nido window: unified mailboxes and two accounts on the left, the message list in the middle and an open conversation on the right">
  <img src=".github/assets/nido-light.png#gh-light-mode-only" width="880" alt="The main Nido window: unified mailboxes and two accounts on the left, the message list in the middle and an open conversation on the right">
</p>

<p align="center">
  Nido keeps all your email accounts in one calm window. Your mail is stored on your computer, encrypted, and Nido talks to your provider directly: no servers in between, no tracking, no ads.
</p>

> [!NOTE]
> **Nido is in development.** Nido is built for any email provider. Today you can connect Gmail accounts and, with IMAP, those of almost any other provider; Outlook and Microsoft 365 come next. Nido's Google app is not verified yet: Google shows a warning when you sign in and only accepts accounts that were added by hand. Google verification is planned.

## Download

Get the latest installer from the [Releases](../../releases/latest) page.

| System | File |
|---|---|
| Windows 10 or 11, 64-bit (almost every PC) | `Nido_<version>_x64-setup.exe` |
| Windows, 32-bit | `Nido_<version>_x86-setup.exe` |
| Debian 12, Ubuntu 22.04 or later, 64-bit | `Nido_<version>_amd64.deb` |

<details>
<summary><b>Windows</b></summary>

1. Download `Nido_<version>_x64-setup.exe` (or `x86` for 32-bit Windows).
2. Open it. The installer is not signed yet, so SmartScreen will warn you: click **More info → Run anyway**.
3. Nido installs for your user only and needs no administrator rights.

</details>

<details>
<summary><b>Debian and Ubuntu</b></summary>

```sh
sudo apt install ./Nido_<version>_amd64.deb
```

- Nido keeps your sign-in in the system's credential store, so you need GNOME Keyring or KWallet. Most desktops already include one.
- On GNOME, the icon next to the clock needs the [AppIndicator](https://extensions.gnome.org/extension/615/appindicator-support/) extension.

</details>

<details>
<summary><b>Checking the download</b></summary>

Every release includes `SHA256SUMS.txt`. Compare it with:

```sh
sha256sum -c SHA256SUMS.txt          # Linux
Get-FileHash .\Nido_<version>_x64-setup.exe   # Windows (PowerShell)
```

It detects a corrupted download; it does not prove who built the file.

</details>

## Features

<table>
<tr>
<td width="50%" valign="top">

**All your accounts, one inbox**<br>
Add several accounts and read them together in unified mailboxes: all inboxes, unread, starred, flagged, to or Cc, attachments, today, sent, drafts, archive, trash and spam. Reorder or hide any of them.

</td>
<td width="50%" valign="top">

**Works offline**<br>
Everything you've downloaded stays readable and searchable without a connection, also with conditions such as `from:ana since:2026-03`. What you write offline waits in the outbox and is sent as soon as you're back.

</td>
</tr>
<tr>
<td valign="top">

**Conversations that stay quiet**<br>
Messages are grouped into conversations. Pin the important ones to the top, and mute the noisy ones so new replies never bring them back to the inbox.

</td>
<td valign="top">

**Fast to act on**<br>
Archive, star, label, move, mark as spam or read, and delete from the toolbar, the hover buttons or the right-click menu, on one message or many at once. Press an address to copy it, search its mail or write to it, and print a message with a preview of its pages.

</td>
</tr>
<tr>
<td valign="top">

**Writing that just works**<br>
Reply, reply all and forward (also as an attachment), with attachments, text formatting and quotes that keep their format. Drafts are saved to your account as you type, and replies go to the address the message asks for. Recipients are suggested as you type, signatures can start from a template, and a sent message can be taken back for a few seconds.

</td>
<td valign="top">

**Built-in spell checker**<br>
Its own checker in English and Spanish, with more languages to download. It underlines mistakes, suggests fixes and can correct as you type. Your text never leaves your computer.

</td>
</tr>
<tr>
<td valign="top">

**Stays up to date by itself**<br>
Nido syncs every minute and when you come back to the window, and notifies you of new mail with buttons to mark it as read or delete it, right from the notification.

</td>
<td valign="top">

**Yours to arrange**<br>
Light and dark themes, the reading pane on the right, at the bottom or hidden, English or Spanish, 24- or 12-hour time, and when a message counts as read. Closing the window can keep Nido in the background, minimize it or quit.

</td>
</tr>
</table>

## Screenshots

<table>
<tr>
<td width="50%" align="center">
<img src=".github/assets/menu-dark.png#gh-dark-mode-only" alt="Right-click menu on a message">
<img src=".github/assets/menu-light.png#gh-light-mode-only" alt="Right-click menu on a message"><br>
<sub>Every action, one right-click away</sub>
</td>
<td width="50%" align="center">
<img src=".github/assets/select-dark.png#gh-dark-mode-only" alt="Several messages selected">
<img src=".github/assets/select-light.png#gh-light-mode-only" alt="Several messages selected"><br>
<sub>Act on many messages at once</sub>
</td>
</tr>
<tr>
<td align="center">
<img src=".github/assets/compose-dark.png#gh-dark-mode-only" alt="Writing a new message">
<img src=".github/assets/compose-light.png#gh-light-mode-only" alt="Writing a new message"><br>
<sub>Writing, with formatting and spell checking</sub>
</td>
<td align="center">
<img src=".github/assets/muted-dark.png#gh-dark-mode-only" alt="The Muted mailbox">
<img src=".github/assets/muted-light.png#gh-light-mode-only" alt="The Muted mailbox"><br>
<sub>Muted conversations stay out of the way</sub>
</td>
</tr>
<tr>
<td colspan="2" align="center">
<img src=".github/assets/settings-dark.png#gh-dark-mode-only" width="70%" alt="Appearance settings">
<img src=".github/assets/settings-light.png#gh-light-mode-only" width="70%" alt="Appearance settings"><br>
<sub>Settings: language, time format, theme, reading pane and what closing the window does</sub>
</td>
</tr>
</table>

## Providers

| Provider | Status |
|---|---|
| Gmail | Available |
| Any provider with IMAP and SMTP (iCloud, Fastmail and Yahoo are filled in for you) | Available, with your password or an app password |
| Outlook and Microsoft 365 | Planned |

The core of Nido doesn't know about any provider: each one is a separate adapter, so adding Outlook or others doesn't change how the rest of the app works.

## Privacy

- **Encrypted on your computer.** Your mail is stored in a database encrypted with SQLCipher. Nido creates a random key the first time it starts and keeps it in the system's credential store, so there is no password to remember.
- **Credentials in the credential store.** Account access tokens and the passwords of IMAP accounts live in Windows Credential Manager or the Linux keyring, never in a file.
- **Safe to open.** Remote images are blocked until you ask for them, opening a link always asks first, and the HTML of each message is shown isolated from the rest of the app.
- **No middleman.** Nido has no servers, no analytics and no ads.

<details>
<summary><b>Everything Nido connects to</b></summary>

| Connection | When | What for |
|---|---|---|
| Google sign-in (`accounts.google.com`, `oauth2.googleapis.com`) | When you add an account, and to renew access | Signing in to Gmail |
| Gmail API (`gmail.googleapis.com`) | While syncing and when you act on mail | Reading, sending and changing your mail |
| The IMAP and SMTP servers of your provider | With an IMAP account, while syncing and when you act on mail | Reading, sending and changing your mail |
| Google contacts (`people.googleapis.com`, `*.googleusercontent.com`) | Only with "Contact photos" on, and if you gave permission | Showing the photos of your contacts |
| `crl3.digicert.com` | Only with "Contact photos" on, once a day at most | A list, the same for everyone, that says which brand logos are no longer valid |
| [wooorm/dictionaries](https://github.com/wooorm/dictionaries) on GitHub | Only when you add a spell-checking language | Downloading that dictionary |
| Image servers named in a message | Only after you choose to load its images | Showing those images |

Nothing else: no telemetry, update checks or crash reports.

</details>

## Keyboard shortcuts

| Keys | Action |
|---|---|
| <kbd>Ctrl</kbd> + <kbd>K</kbd> | Search all mail |
| <kbd>Ctrl</kbd> + <kbd>B</kbd> | Show or hide the sidebar |
| <kbd>Ctrl</kbd> + <kbd>1</kbd> | All accounts |
| <kbd>Ctrl</kbd> + <kbd>2</kbd>, <kbd>3</kbd>… | The inbox of the first account, the second… |
| <kbd>Esc</kbd> | Clear the selection, or close a menu or dialog |

## Building from source

<details>
<summary><b>Requirements</b></summary>

- Stable [Rust](https://rustup.rs) and [Node.js](https://nodejs.org) 24.
- **Windows:** the Visual Studio Build Tools (with "Desktop development with C++") and [Strawberry Perl](https://strawberryperl.com), needed to build the database encryption. The Perl that ships with Git will not work.
- **Linux (Debian or Ubuntu):**
  ```sh
  sudo apt install build-essential libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev
  ```

</details>

<details>
<summary><b>Google credentials</b></summary>

Nido needs its own Google OAuth client; the repository does not include one.

1. In [Google Cloud](https://console.cloud.google.com), create a project and enable the **Gmail API** and, for the photos of contacts, the **People API**.
2. Set up the consent screen (*External* type), add your account as a test user and add the scopes `https://www.googleapis.com/auth/gmail.modify` and, for the photos, `https://www.googleapis.com/auth/contacts.readonly`.
3. Create an **OAuth client ID** of type *Desktop app*.
4. Put the ID and the secret in the `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` variables. They are embedded at build time and never stored in any file in the repository.

In testing mode, Google signs you out every 7 days.

</details>

<details open>
<summary><b>Run, build and test</b></summary>

Run the app with hot reload. `tauri.dev.conf.json` gives it its own data (`app.nido.dev`), separate from an installed Nido:

```sh
cd ui
npm ci
GOOGLE_CLIENT_ID=… GOOGLE_CLIENT_SECRET=… npm run tauri -- dev --config tauri/tauri.dev.conf.json
```

Build an installer, from the root of the repository and with the same variables. It ends up in `target/release/bundle/`:

```sh
node ui/node_modules/@tauri-apps/cli/tauri.js build
```

Check your changes the way CI does. The tests use neither the network nor credentials:

```sh
cargo fmt --all
cargo lint               # clippy with warnings as errors
cargo test --workspace
```

There is also a command-line program to use the core without a window, for example `cargo run -p nido-cli -- login` or `cargo run -p nido-cli -- sync`. It is meant for testing, not for everyday use.

</details>

<details>
<summary><b>How it's built</b></summary>

| Part | What it does |
|---|---|
| `crates/domain` | The model and the ports (traits). No I/O. |
| `crates/app` | The use cases, generic over the ports. |
| `crates/mail` | Building and parsing MIME messages. |
| `crates/store` | The local database, encrypted with SQLCipher. |
| `crates/auth` | OAuth sign-in and the system credential store. |
| `crates/providers/gmail` | The Gmail adapter. Each provider gets its own crate in `crates/providers/`. |
| `crates/providers/imap` | The adapter for any IMAP and SMTP server. |
| `crates/spell` | The spell checker. |
| `crates/revocation` | Which brand logos are no longer valid. |
| `crates/cli` | The command-line program. |
| `tauri/`, `ui/` | The desktop app: Tauri outside; React, TypeScript and Tailwind inside. |

The core follows a hexagonal architecture: adding another mail provider should only take a new crate, without touching `domain` or `app`. The work plans (`docs/plan/`), the task queue (`docs/QUEUE.md`) and the project rules (`CLAUDE.md`) are in Spanish.

</details>

## Contributing

Bug reports and ideas are welcome as [issues](../../issues). **Pull requests are not accepted without a copyright assignment agreement signed beforehand.** See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Found a security issue? Please don't open an issue: report it privately as explained in [SECURITY.md](SECURITY.md).

## License

Nido's code is released under the [Mozilla Public License 2.0](LICENSE): you can use, study and modify it, and if you distribute changes to its files, you must publish them under the same license. Third-party dependencies keep their own licenses; their notices can be read in the app, under *Settings → About*. The logos of other brands (`ui/src/logos/`) belong to their owners.

The name "Nido" and its logo are not covered by the license: they may not be used to identify another product or a modified version.
