# Security

Nido stores email, account access credentials and personal data. If you find a security issue, thank you for reporting it before talking about it in public.

## How to report

Use GitHub's private reporting: the repository's **Security** tab → **Report a vulnerability**. Only the maintainer can see it.

Don't open a public issue or pull request for a security issue, and don't post the details anywhere else until it is fixed.

It helps a lot to include:

- The Nido version and the system (Windows or Linux, 64- or 32-bit).
- What the issue allows and how to reproduce it, step by step.
- If a specific email is needed to trigger it, its source (`.eml`) without personal data.

## What happens next

You'll get an acknowledgement, the report will be looked into and, if it is a real issue, it will be fixed in a new version. Once that version is out, the issue can be disclosed, with credit to whoever found it if they want it. Nido is a small project: there are no guaranteed deadlines.

## Supported versions

Only the latest version published on *Releases*. Older versions get no fixes: please update.

## What counts as a security issue

For example:

- An email that manages to run code, read files on the computer or escape the isolation of HTML content.
- An email that loads remote images or resources without being asked to, or opens a link without confirmation.
- Access to session tokens, the database key or stored mail without the user's permissions.
- Ways to send, delete or change mail without the user asking.

These do not count as security issues:

- That the Google client secret ships inside the installer: desktop apps can't hide it, and Google expects this.
- That the installer is unsigned and Windows warns when opening it.
- Issues in a dependency that don't affect Nido: report them directly to that project.
