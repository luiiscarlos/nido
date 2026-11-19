# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Mailspring plugin (Electron 1.26.x): React components plus LESS stylesheets loaded by Mailspring's package system. Target OS first: Windows 11. Design mockups are static HTML artifacts until a direction is approved.

## Users

First user is the author: a developer on Windows who runs two Gmail accounts in Mailspring. Daily mail mixes high-volume automated notifications (App Store Connect, GitHub, services) that need fast triage with conversations with real clients that need careful replies. Later the plugin is meant to be published for other Mailspring users, so personal choices must stay configurable.

## Product Purpose

Nido redesigns Mailspring's style and layout. Success: a calm, low-noise interface that also looks modern; the main view shows only what is needed and everything secondary lives in Settings or its own page.

## Positioning

Not a new mail client: a skin and layout layer over Mailspring that removes chrome (custom title bar with only icon, centered name and window controls; no toolbar) while keeping Mailspring's sync, accounts and features intact.

## Capabilities and Constraints

- Must not modify Mailspring core; everything lives in the plugin.
- Confirmed layout decisions: Windows title bar = app icon left, "Mailspring" centered, minimize/maximize/close right, nothing else. Toolbar hidden. Add account and Settings visible from the main view. Everything else reachable from Settings or a separate page.
- Plugin, not a theme (confirmed by the user): it must ship both light and dark modes, following the OS by default with a manual override. The orange accent was rejected; the user chose the monochrome accent: ivory/white in dark mode, near-black in light mode. Typography style (Bricolage display + Inter, weight as state) is approved; the overall greys are still under review.
- Keep Mailspring's unified mailbox model (confirmed by the user): "Inbox" shows all accounts and expands as a tree with one child inbox per account; "Unread", "Starred", "Snoozed" and similar are plain cross-account buttons with no per-account children (Unread confirmed by the user: no expand). Account-specific folders/labels sit below, grouped by account.
- Open: whether Compose and Search count as main-view actions; hover actions on list rows; Settings in-window vs separate window.
- Reference of current state: Mailspring default dark theme (screenshot provided by the user, 2026-11-19).

## Evidence on Hand

No brand assets beyond the Mailspring icon. Mockups must use example accounts and messages, never the user's real addresses.

## Product Principles

1. Less on screen: every visible control earns its place; secondary actions move out of the main view.
2. Calm first, modern second: modern look must not add noise.
3. Triage and reply both matter: automated volume and client conversations get different treatment.
4. Multi-account is first-class.
5. Personal now, publishable later: no hardcoded personal data.
