# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Personal fork of Mailspring frozen at 1.26.2 (Electron, TypeScript/React, LESS). Changes are made in place in `app/static/style`, `app/internal_packages/*` and `app/src`. Target OS first: Windows 11. Full mockup: `design/nido-muestra.html`.

## Users

First user is the author: a developer on Windows who runs two Gmail accounts in Mailspring. Daily mail mixes high-volume automated notifications (App Store Connect, GitHub, services) that need fast triage with conversations with real clients that need careful replies. It replaces the installed Mailspring and is for personal use only.

## Product Purpose

Nido redesigns Mailspring's style and layout. Success: a calm, low-noise interface that also looks modern; the main view shows only what is needed and everything secondary lives in Settings or its own page.

## Positioning

Not a new mail client: a skin and layout layer over Mailspring that removes chrome (custom title bar with only icon, centered name and window controls; no toolbar) while keeping Mailspring's sync, accounts and features intact.

## Capabilities and Constraints

- Fork, not plugin (decided 2026-11-19): layout and styles may change anywhere in the code, and since 2026-12-07 features may be fixed, changed and added too (new ones are agreed first; undecided ones wait in "Pendiente de discutir", `docs/nido/plan.md`). Personal use only, not published.
- Confirmed layout decisions: Windows title bar = app icon left, "Mailspring" centered, minimize/maximize/close right, nothing else. Toolbar hidden. Add account and Settings visible from the main view. Everything else reachable from Settings or a separate page.
- Light and dark modes (confirmed by the user): it must ship both, following the OS by default with a manual override. The orange accent was rejected; the user chose the monochrome accent: ivory/white in dark mode, near-black in light mode. Typography style (Bricolage display + Inter, weight as state) is approved; greys start from the mockup values and are tuned in the real app.
- Sidebar (decided 2026-11-26, replaces the Inbox tree): a flat list of cross-account mailboxes under "All Accounts" (All Inboxes, Unread, Starred, Snoozed, All Sent, All Drafts and each account's inbox by default; All Trash, Important, To or CC, Attachments, Today, All Archive and All Junk can be turned on), none of which expands. The user picks which show and their order in the blocking "Choose & Reorder Mailboxes" dialog from the account switcher. Below, each account folds open under its address with Inbox, Drafts, Sent, Spam, Trash, All Mail and its labels/folders. "Flagged" is Important, since Starred and Flagged are the same IMAP flag.
- No app menu (decided 2026-11-19): an Outlook-style app rail (Mail, Calendar, Contacts, Activity, Settings) replaces it; Quit lives only in the system-tray menu.
- Reference of current state: Mailspring default dark theme (screenshot provided by the user, 2026-11-19).

## Evidence on Hand

No brand assets beyond the Mailspring icon. Mockups must use example accounts and messages, never the user's real addresses.

## Product Principles

1. Less on screen: every visible control earns its place; secondary actions move out of the main view.
2. Calm first, modern second: modern look must not add noise.
3. Triage and reply both matter: automated volume and client conversations get different treatment.
4. Multi-account is first-class.
5. No hardcoded personal data: mockups and defaults use example accounts.
