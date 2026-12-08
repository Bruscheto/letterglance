## Why

Letterglance lets people read and clear mail quickly. Three slow steps are left: writing Gmail search syntax, reading long messages in a small popup, and starting a reply. A language model can help with all three. People bring their own OpenAI or Anthropic API key, and Letterglance still runs no servers.

## What Changes

- **Assist, off by default.** In Settings, the user chooses Off, OpenAI or Claude, pastes their API key and picks a model. Saving a key shows what is sent and to whom, asks for consent, and requests host permission for that provider only.
- **Natural-language search.** With Assist on, the search field can turn a plain sentence ("Stripe invoices from last month") into a Gmail query. The query is shown and can be edited. Only the typed sentence is sent, never mail.
- **Summary in Peek.** A "Summarize" action (`Shift+S`, since `S` is Snooze) sends the open message and shows a short summary above the body.
- **Reply suggestions.** A "Suggest" action in the reply composer gives two or three short replies. Choosing one fills the draft, which the user edits and sends as usual, with the same Undo window.
- **Only on request.** Nothing goes to a provider in the background. The worker, notifications and badge never use Assist.
- **No mail on disk.** Results live in popup memory and are gone when it closes. The API key is stored in `chrome.storage.local`, never synced, and can be removed at any time.
- **Disclosures.** Update `privacy.html`, `store/listing.md` (description, permissions, data disclosures, OAuth data-flow answer, demo video) and the README. Remove the claim that no third party receives data and the claim that the security assessment should not apply.
- **Manifest.** Add `optional_host_permissions` for `https://api.openai.com/*` and `https://api.anthropic.com/*`. Nothing is added to the permissions requested at install.

## Capabilities

### New Capabilities
- `ai-assist`: provider setup and consent, key storage, the three assisted actions, and their privacy rules.

### Modified Capabilities
None. No specs exist yet.

## Impact

- New code: `src/ai/` (provider interface, OpenAI and Anthropic providers loaded on demand, a mock for the web preview, prompts, the `useAssist` hook).
- Changed: `src/popup/Settings.tsx` (Assist card), `src/popup/InboxHeader.tsx` (search), `src/popup/Peek.tsx` and `PeekParts.tsx` (summary, suggestions), `src/popup/useInboxShortcuts.ts` (`S`), `src/shared/store.ts` (assist record), `src/shared/types.ts`, `public/manifest.json`.
- Dependencies: `@anthropic-ai/sdk` and `openai`, both loaded with dynamic `import()` so popup startup is unchanged when Assist is off.
- Store and OAuth: the listing changes and Google's restricted-scope review must be submitted again. The data-handling change can raise the CASA assessment level.
