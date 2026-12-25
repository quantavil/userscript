# Better Gmail

Version 0.9.0 is a local Tampermonkey userscript that improves Gmail message rows and opened conversations.

## Features

- Rows show the sender's address under the name, on a soft tint derived from that address. In a conversation this is the latest unread participant other than you; your own address is never shown.
- Click the address to copy it, or focus it and press Enter or Space. Click elsewhere on the row to open the message.
- When a subject or preview announces a one-time code (OTP, verification or sign-in code), a **Copy 123456** chip appears before the subject, so you can copy it without opening the mail.
- Opened messages collapse Gmail-marked signatures and trailing quoted history behind Show/Hide buttons. Forwarded messages, inline replies and quote-only messages stay visible. The userscript-manager menu turns collapsing off for the current page session.
- **Print open**, beside Gmail's own print icon, prints only the messages you expanded, with recipients, attachment names and their full signatures and quotes. The same action is **Print expanded messages** in the userscript-manager menu (access key `p`).

The script does not store data. Clipboard access occurs only when you choose a copy action and depends on browser permissions.

## Install and develop

Requires Bun, Vite+, and Tampermonkey or a compatible userscript manager. On Chrome, enable the extension's Allow User Scripts setting when required.

```bash
bun install
bun x vp dev
bun x vp build
bun run verify
```

`bun x vp dev` provides a development install URL. `bun x vp build` writes `dist/better-gmail.user.js`; install or update it in your userscript manager. Gmail's interface can change; if controls stop appearing, its selectors may need an update in `src/selectors.ts`.

## License

GPL-3.0-or-later. See [LICENSE](LICENSE) for the full license text. The generated userscript includes the license identifier in its metadata.
