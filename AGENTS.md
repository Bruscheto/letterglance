# Prototype Instructions

Run the local server yourself and open the preview in the browser available to this environment. Do not give the user server-start instructions when you can run it.

Before making substantial visual changes, use the Product Design plugin's `get-context` skill when the visual source is unclear or no longer matches the current goal. When the user gives durable prototype-specific design feedback, preferences, or decisions, record them in `AGENTS.md`.

When implementing from a selected generated mock, treat that image as the source of truth for layout, component anatomy, density, spacing, color, typography, visible content, and hierarchy.

Build app UI in `src/`. Keep `.openai/hosting.json`, `worker/index.js`, `scripts/prepare-sites-build.mjs`, and `tests/sites-worker.test.mjs` intact so the same local prototype can be handed to Sites. Before a Sites handoff, run `npm run build` and `npm run test:sites`; the build must leave `dist/client/index.html`, `dist/server/index.js`, and `dist/.openai/hosting.json`.
Use English for the interface and all sample content.
Keep the popup minimal, modern, gentle, and quiet, with restrained account colors and lightweight typography.

## Design decisions
- The serif / cream / tinted-avatar look was rejected as "too AI". Exception chosen by the user (Dec 2026, from their mock): Settings account rows use a solid account-color tile with the account's initial. The popup should feel like a modern, quiet everyday utility: neutral cool grays, one typeface (Atkinson Hyperlegible Next), hierarchy through weight rather than size.
- Color only identifies accounts (blue, green, amber, violet). Primary buttons use ink, not a brand color.
- The sorting bar under the account tabs (unread split by account) is the one signature element. Status, confirmations and Undo live in the footer status bar, not floating toasts.
- No all-caps labels, middle-dot meta strings, or arrows appended to links.
- Users choose the popup size (Small, Medium, Large, Extra large; also + / − keys). The original size felt too small, so Medium (1.1×) is the default. Every size must stay within Chrome's 600px popup height.
- Mail content never goes to disk. The instant-open paint of the last inbox (public/boot.js, src/gmail/firstPaint.ts) stays in chrome.storage.session, even though the first open after a Chrome restart can't use it; only the popup's size and color are kept in localStorage.
- One exception (Dec 2026, user's choice): a snooze has to outlast a browser restart, so chrome.storage.local keeps each snoozed message's id, thread id, account and wake time, never its sender or subject. Ids of mail already seen stay in chrome.storage.session; only the newest arrival time per account goes to disk, so mail that arrives while Chrome is closed still notifies.
- AI (Dec 2026, user's choice): bring-your-own-key Assist with OpenAI or Claude, shipped in the first store release rather than after review. Off by default, consent per provider, requests only on an explicit user action (never in the background), results only in popup memory. Spec: `openspec/changes/add-ai-assist/`. The model picker stays small and plain: GPT-6 Luna (default) or GPT-6.2 Sol, Claude Haiku 5.5 (default) or Sonnet 5.5, names only, no "fastest / most capable" tags, which made the choice feel harder than it is.
- Primary use case (Dec 2026, user's choice): the glance. Most opens ask "does anything need me?", so answer that first, with a verdict before the list, and let the user leave in seconds. Catch-up triage of a backlog is secondary. Summaries state what a message asks of the user, not what it says. The needs-you rule adapts per sender: implicit signals (replied, starred, opened from others) only promote a sender; only the user's explicit "Doesn't need me" demotes one. Every adjusted sender is visible and removable in Settings. No exception to "mail content never goes to disk" (Dec 2026, user's choice): sender addresses and message ids count as mail content, so glance and feedback state never goes to chrome.storage.local.
- Settings account cards follow the user's mock: initial tile header, "Appearance" (name field and round color dots with a check) and "Preferences" (switch rows) sections divided by inset rules, and a footer with a drag handle ("Reorder account") and a "…" menu holding Sign in again and Remove account.
- No black focus or selection frames (Dec 2026, the user found them ugly). Buttons, tabs and rows use a mid-gray ring (`--ring`) only for keyboard focus; fields use a darker border with a faint halo (`--halo`); a shortcut drops focus from the last clicked button so its ring doesn't linger; selected rows use a light tint and a gray check.

- New mail should be easy to notice with a short chime and a brief visual shake in the popup. Respect reduced motion.
- On new mail, the toolbar mark rocks slightly once. Prefer a short, natural-sounding cue. Settings offers Yaru, Ocean, and Oxygen mail sounds. Oxygen is the default. Selecting a sound previews it.
- In Settings, pair simple monochrome section icons with visible control labels and group related notification controls in one card.
- Settings (Dec 2026, user's choice): everyday options stay at the top level; one folded "Advanced" group at the end holds Undo send, the Assist model, summary detail and additional instructions. Summary language stays in the Assist card. Spec: `openspec/changes/add-send-delay-and-summary-options/`.
- Undo send defaults to 5 seconds (Off, 5, 10, 20, 30). A waiting reply is a Gmail draft that the background worker sends, so closing the popup never loses it; Undo deletes the draft.
- Additional instructions are added to the built-in Assist prompts, never replace them, and never reach the glance's "what it asks" lines or search.
