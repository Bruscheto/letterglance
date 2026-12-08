## Context

Letterglance is a Manifest V3 popup with no servers. Gmail data goes from `gmail.googleapis.com` to the browser and stays there. `gmail.modify` is a restricted scope, so Google's Limited Use rules apply. Sending Gmail data to a third party is allowed only for a user-facing feature that is "visible and prominent", and "only with the user's consent". Product rules in AGENTS.md also apply: quiet UI, color only for accounts, status in the footer, and no mail content on disk.

## Goals / Non-Goals

**Goals**
- Bring-your-own-key Assist with OpenAI or Anthropic, used for search, summaries and reply suggestions.
- Every request starts from a user action that shows what will be sent.
- Popup startup stays the same speed when Assist is off.
- The web preview shows the whole flow with a mock and no network.

**Non-Goals**
- On-device models (Chrome built-in AI). Can be added later as another provider.
- A hosted proxy or developer-paid usage.
- Background use: notification triage, auto-summaries, auto-categories.
- Translation, date extraction and the "To reply" list. Later changes.

## Decisions

**One interface, three implementations.** `src/ai/types.ts` defines:

```ts
interface Assistant {
  toQuery(text: string, now: Date): Promise<string>;
  summarize(message: AssistMessage): Promise<string>;
  suggestReplies(message: AssistMessage): Promise<string[]>;
}
```

`AssistMessage` holds only sender, subject and plain-text body. The implementations are `anthropic.ts`, `openai.ts` and `mock.ts`. The popup cannot tell them apart, just as `MailSource` already hides whether mail is mock or Gmail.

**Official SDKs, loaded lazily.** Use `@anthropic-ai/sdk` and `openai`, both with `dangerouslyAllowBrowser: true`, because the key belongs to the user and never passes through us. Each provider module is loaded with `import()` the first time it is needed. The popup bundle size stays the same. The alternative was raw `fetch`, which is smaller but means maintaining error handling and retries ourselves.

**Models.** The tasks are short, so each provider defaults to its small, fast model, chosen by the user (Dec 2026): GPT-6 Luna (`gpt-6-luna`) and Claude Haiku 5.5 (`claude-haiku-5-5`), both $0.10 / $0.50 per million input / output tokens. Settings offers one alternative each, GPT-6.2 Sol and Claude Sonnet 5.5, with plain names and no tier labels: the choice should not feel weighty. Every request uses effort `low`. Server-side `fallbacks` stays off: a refusal shows "Couldn't summarize this message" in the footer.

**Structured output.** `suggestReplies` and `toQuery` use the provider's structured output, a JSON schema with an array of strings or a single query string. The result is validated before use: up to 3 replies, each at most 500 characters. The query is one line, at most 300 characters, with no newlines. Invalid output counts as a failure, not as a partial result.

**Input size.** The body is sent up to `MAX_BODY_CHARS = 20_000`. If a message is longer, the summary says "Summary of the first part of this message" instead of cutting it off silently. Quoted history (`>` lines and "On … wrote:" blocks) is removed first, using the existing body parser.

**Consent model.** Consent is recorded per provider: `{ provider, consentedAt, version }`. `CONSENT_VERSION` increases whenever the description of what is sent changes, and consent must then be given again. The consent text appears inline in the Assist card when a key is saved. There is no separate modal. The text: "When you choose Summarize or Suggest, Letterglance sends that message's sender, subject and text to OpenAI using your key. Search sends only what you type." Saving the key also calls `chrome.permissions.request` for that provider's host, from the click. If permission is refused, nothing is saved.

**Key storage.** The key is stored in `chrome.storage.local` under `lg:assist`, apart from `lg:settings`, so settings export or migration never touches it. It is encrypted with AES-GCM under a non-extractable `CryptoKey` kept in the extension's IndexedDB (`src/ai/vault.ts`), so profile files and backups hold only ciphertext. This raises the bar but does not stop malware that can read the whole Chrome profile. Setup also advises a dedicated key with a monthly spend limit, which bounds the damage if a key leaks. It is never put in `storage.sync`, `localStorage`, logs or error messages. Removing the key deletes the record and calls `chrome.permissions.remove` for that host.

**Results in memory only.** A `Map` in `useAssist` caches results by `provider:model:messageId`. It is never persisted and is cleared when the popup closes. This follows the "mail content never goes to disk" rule.

**Search UX.** With Assist on, the search field gets a quiet "Ask" text button. `Cmd/Ctrl+Enter` does the same. Plain `Enter` still runs a literal Gmail search. The generated query replaces the field text and runs immediately. The user can see it and edit it. Explicit is better than guessing whether input is natural language.

**Placement and styling.**
- The summary is a muted block at the top of the Peek body, with a plain "Summary" label and no icon.
- Suggestions are text chips above the composer textarea.
- Loading, errors and the "first part" note go in the footer status bar.
- No sparkles, gradients or brand colors.

**Errors.** Errors are mapped from the SDKs' typed exceptions. They are never found by matching strings.
- Authentication error: "API key not accepted".
- Rate limit: "Provider is busy, try again".
- Connection error: "Offline".
- Refusal or invalid output: "Couldn't summarize this message".

Every error is shown once in the footer, with no automatic retry beyond the SDK's own.

## Risks / Trade-offs

- **Google review may reject or delay the release.** Mitigation: prominent consent, actions only on request, a demo video that shows consent and network traffic going only to the chosen provider, and an accurate privacy policy. Because AI ships with the first release, this risk delays the whole launch.
- **A higher CASA assessment level** from third-party data flow. Trade-off accepted, as the user chose.
- **A key stored on disk in the browser profile.** Encrypted at rest, but recoverable by anyone who can read the whole profile. It belongs to the user, we advise a spend limit, tell them where it is stored and offer Remove. A session-only option is deferred.
- **Bundle and SDK size.** Mitigated by dynamic import. Verify that the popup chunk size does not change.
- **Provider data retention** follows each provider's API terms. We link to them from `privacy.html` and make no claims beyond that.

## Open Questions

- Whether to add a session-only key option in v1. The default answer is no.
- "Sign in with ChatGPT" (OpenAI OAuth) instead of a pasted key. Plan usage targets open-source and local apps; paid or hosted apps go through an interest form. The docs do not cover browser extensions, ask for a loopback callback, and say to keep tokens out of browser storage. Deferred until OpenAI confirms extensions can use it.
