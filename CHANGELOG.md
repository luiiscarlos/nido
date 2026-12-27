# Changelog

Newest first. Each published version has its `v*` tag and its page on GitHub *Releases*.

## 0.2.4 (unreleased)

### New
- With "Contact photos" on, the icon of a message also comes from what it says, and not only from who sends it: money, travel, shopping, leisure, social networks, services and a new one, a padlock, for codes and sign-ins. It is worked out on your computer. Mail from personal addresses, or from a sender that the mail server did not confirm, keeps its initial.
- The labels of the sidebar can be renamed and deleted from their right-click menu (Gmail). Deleting one asks first, and does not delete its messages.
- "Edit", in the sidebar, has a "+" next to each Gmail account to create a label.
- Each conversation of the list shows the icons of its labels, in their colours.
- The older messages of a conversation that were opened can be folded again.

### Changes
- The flag has its own button in each row, under the star. In the toolbar it takes the place of the star, which is now in the menu next to it.
- Copying an address says so. The menu of an address is shorter: "Copy the address", "Search" and "Write".
- Short notices float at the bottom of the window instead of pushing the message down.

## 0.2.3 (released 2026-12-26)

### New
- First start: instead of an empty window, Nido greets you with its bird and walks you through connecting your first accounts (Gmail or any IMAP account, up to five here). The mail downloaded so far is counted live for each one, and you can add another account while it runs. Settings → Accounts works as before.
- Closing Nido to the icon next to the clock now closes its window for real instead of hiding it. Mail still arrives, goes out and is announced every minute; the icon opens a fresh window.
- IMAP accounts: Settings → Accounts → Add account now offers a list of providers; "IMAP" connects any account with an IMAP and an SMTP server using its password (or an app password). Nido checks the password with the server before keeping anything, and keeps it in the system's credential store. Presets fill in iCloud, Fastmail and Yahoo. Only encrypted connections are used. Folders are synced one by one; moving a message to another folder works, labels do not exist on these accounts. Outlook and Gmail through IMAP are not offered: they ask for OAuth, not a password.
- Undo send: after pressing Send the message is held for a few seconds (5 by default; 10, 30, 60 or none in Settings → Writing) and a floating notice offers "Undo" to bring it back to the editor, with a line showing the time left.
- Signatures: several per account with formatting, one of them the default. Write them in Settings → Signatures; new messages, replies and forwards start with the default one, and the signature button next to "Cc" changes or removes it. It goes under what you wrote, above the quoted message.
- Signature templates: a new signature can start from a template (simple, classic, compact or featured). Pick one, fill in your name, job title, company, phone, email and website, and see the result as you type; it is saved as an ordinary signature that you can still edit by hand.
- If the composer fails while it is painted, the rest of the window stays and a notice says what failed, with a button to close it; if the whole window fails, a notice offers to reload it, instead of a black screen.
- Your own signature templates: write a signature with holes such as {{Name}} or {{Phone}}, save it as a template, and next time fill the holes in a form. Templates are kept per account and can be deleted.
- Signature picture: a signature can carry one picture (PNG, JPEG or GIF, up to 256 KB and 1200 pixels a side), such as a logo. It travels inside the message under the text, and what the picture says about where it was made (camera, place, date) is removed before it is kept. It is not added to drafts.
- Reply-To: a "Reply to" button next to "To" opens a field with the address the answers should go to.
- Formatting bar: Font and Size are buttons that show their value, and there are new buttons for strikethrough, quote and emojis. The buttons have no background and are square. When the window is narrow the bar gives way piece by piece, only as far as needed: first the name of the font, then the name of the size, then quote, link and clear formatting go into a "More options" menu, and last bold, italic, underline and strikethrough share one menu. The two kinds of list share one menu too. The "Write your message" hint no longer sits over an empty quote or list.
- The Cc, Bcc and Reply to rows have an X to close them and close by themselves after ten seconds with nobody in them; they open and close smoothly, and each address badge and the emoji panel appear with a short animation. Fonts: Arial, Georgia, Verdana, Courier New, Times New Roman and Trebuchet MS.
- Recipient suggestions: typing in "To", "Cc" or "Bcc" offers the addresses of the account you have written to or heard from, most frequent first. Nothing leaves your computer.
- Links `mailto:` in a message can open a new message in Nido with the address, subject and text filled in (only To, Cc, Subject and Body are read; Bcc and attachments in the link are ignored).
- Nido can be the program for mail links on Windows: the installer lists it among the programs that open `mailto:` links, and Settings → Writing → Default mail program opens the Windows page where you choose it. A link opened from a web page or another program starts Nido (or reaches the one that is open) with a new message filled in. You need to install this version for Windows to list it.
- Opening a message from the list while you are writing one: if you have written something, it is kept as a draft and the message opens, with a notice that offers "Back"; if there is nothing written, the composer just closes. Before, the message did not open until you closed the composer.
- With "Contact photos" on, the list and the message show the photo of your Google contacts, the logo of 49 well-known brands (the one each gives to mail programs) or a coloured icon for the kind of sender (shopping, money, travel, leisure, social or services), when Gmail confirms that the message really comes from there. For the logos, Nido downloads at most once a day a list of revoked certificates, the same for everyone. Messages downloaded before this version keep the initial. Google asks for permission to see your contacts when you connect an account, and you can refuse it; for an account that is already connected, add it again in Settings → Accounts.
- Entering the empty search box lists the words it understands, each with an example.
- Nido opens `.eml` files: the installer lists it among the programs that open them. The message is only shown, with a notice that it is not in your mail; remote pictures stay blocked until you load them. You need to install this version for the system to list it.
- The search box understands conditions: `from:`, `to:`, `subject:`, `in:` (a mailbox or a label), `before:` and `since:` (`2026`, `2026-03` or `2026-03-15`), `is:` (`read`, `unread`, `starred`, `flagged`) and `has:attachment`, with or without a space after the colon, joined with `AND` or `OR`. For example, `from: ana since:2026-03 OR in:spam`.
- Gmail labels can be made from "Label as…", by typing a name that does not exist, and painted from the right-click menu of the label in the sidebar.
- Conversations can carry a flag, apart from the star, and the "Flagged" mailbox gathers them (turn it on with "Edit" in the sidebar). Flags are kept only on this computer.
- Gmail labels show their colour in the sidebar, in "Label as…" and in the open message, from the next sync.
- "Jump to a date…" in the options menu of the list opens a calendar and starts the list at that day.
- The menu of a message has "Print…", with who sent it, to whom and when. On Windows it opens a screen with a preview of the pages, the printer, copies, pages, orientation, colour and sides, and "Save as PDF"; "More options…" opens the system dialog, which is the one used on Linux. "Download as .eml" saves the message as it was received in Downloads. Pictures that are blocked are not loaded to print it. Menus no longer scroll when they fit in the window.

### Changes
- Replying and forwarding happen under the conversation, with the whole composer, instead of taking the pane; the conversation stays in sight. Reply, Reply all and Forward are now at the top, before Archive.
- The mailboxes are organised in the sidebar itself: "Edit" turns each one into a tick box with a grip, and the accounts can be reordered too. New installations start with All inboxes, Unread, Sent, Drafts and Trash; the rest can be turned on there. If you had never chosen which ones to show, you will see this shorter list as well.
- "Sync" and "Settings" are at the bottom of the sidebar, and the options menu has "Manage accounts".
- Pressing a link in a message shows its full address right above it, with "Open", instead of a dialog.
- The message header shows the initial of the sender. Attachments and the notice of blocked images share one look, and the button of an attachment says "Download".
- The top bar has "Move to junk" next to the trash, and labels and spam in a "More options" menu next to the star. While selecting, the title of the list says how many are ticked.
- The outbox looks like the mail list and says when each message was put there.
- The button to stop a sync is in the "Sync" row of the sidebar, and no longer in the options menu.
- With several accounts, the options menu of the list switches between all of them and the inbox of one (Ctrl+1 for all, Ctrl+2 for the first, and so on). It can also show the initial of the sender on every row ("Contact photos", off by default).
- "Select all" ticks every conversation of the view, not only the loaded ones. An action on many of them shows how far it has got and can be stopped, also with Esc; what was not reached stays ticked.
- With Nido in dark, the menu of a message can show it on a light background, or darken one that comes with its own colours. It is for that message, while it is open.
- The mouse wheel scrolls smoothly. It can be turned off in Settings → Appearance, and it is off with reduced motion in the system.
- Pressing an address in a message, in its text or in who sent it and to whom, offers to copy it, search its mail or write to it.
- Pressing the name of a sender shows the address, the recipients and the full date under it. Each row of the list ends in an arrow.
- With nothing open, the reader asks you to select a message, or says what you are looking at. The search boxes have a button to clear them.
- The composer has a button to turn the spelling check on and off, and attaching is an icon.
- In the composer, the signature button is always there, and offers to create one when the account has none. Tab goes from "To" to the subject without stopping at the signature, Cc, Bcc and Reply to buttons.
- Opening a message, the composer or a menu has a short animation, and the one of editing the mailboxes is smoother. With reduced motion in the system there is none.
- The "Select" button is back in the mail list, at the top and left of the filter; while selecting it turns into "Cancel", the filter folds away and "Select all" moves into the options menu (the row under the search box is gone).
- The message actions at the top are centred in the pane, and not in the room left between the "Compose" button and the window buttons.
- Recipients become badges once they are written: a comma, Enter, leaving the field or choosing a suggestion closes the address, and Backspace removes a whole one. Cc and Bcc are buttons next to "To" that open their rows.
- The new-mail notice on Windows keeps only "Mark as read" and "Close": the "Move to trash" button is gone.
- Tab accepts the suggestion (the first one, or the one marked with the arrows) without reaching for the mouse.
- Tab no longer stops at the buttons of the formatting bar, and their focus ring follows the shape of the button.
- The name is written "Nido" with a capital letter in the tray icon menu, the notifications and the messages inside the app.

## 0.2.2 (released 2026-12-23)

### New
- Closing the window keeps Nido running in the background with an icon next to the clock; in Settings → Appearance you can choose to minimize or quit instead.
- Installers for 32-bit Windows (x86) and 64-bit Linux (`.deb`: Debian 12, Ubuntu 22.04 or later).
- New-mail notifications on Linux too.

## 0.2.1 (released 2026-12-23)

### New
- A Windows notification when mail arrives while Nido is open and idle, with buttons to mark it as read or move it to the trash; choose what it shows, or turn it off, in Settings → Reading.

### Fixes
- "Reply" goes to the address the message asks for, when it isn't the sender's.

### Before updating
- The local database is upgraded when this version opens, and earlier versions can no longer read it.

## 0.2.0 (released 2026-12-23)

### New
- Outbox: messages written offline are sent when you're back online.
- Text formatting while writing, and quotes that keep their formatting when replying and forwarding.
- Built-in spell checker in English and Spanish, with more languages to download.
- The app in English or Spanish, and 24- or 12-hour time.
- Muting threads, with their own mailbox.
- More mailboxes: "To or Cc", "Attachments", "Today" and, with several accounts, each account's inbox.
- Choosing when a message is marked as read.
- Version and third-party licenses in Settings → About.

### Changes
- New colors in both themes.
- Filter and sort in a single menu; redesigned list and action buttons.
- Syncs every minute and when you come back to the window, and shows it in the list header.
- Selecting starts with a right-click.

### Before updating
- The local database is upgraded when this version opens, and 0.1.0 can no longer read it.

## 0.1.0 (released 2026-12-21)

First version, Windows only and with Gmail accounts.

- Several accounts at once, with unified mailboxes that can be reordered and hidden.
- Encrypted local copy, to read offline what has already been downloaded.
- Read, search, archive, star, label, move, spam and trash, also on several messages at once.
- Write, reply, reply all and forward, with attachments and drafts in Gmail.
- Remote images blocked and confirmation before opening a link.
- Light and dark themes, and a reading pane on the right, at the bottom or hidden.
