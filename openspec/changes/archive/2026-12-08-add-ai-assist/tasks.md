## 1. Foundation

- [x] 1.1 Add `@anthropic-ai/sdk` and `openai`, and confirm current OpenAI model IDs and structured-output usage from the docs
- [x] 1.2 `src/ai/types.ts`: `Assistant`, `AssistMessage`, `AssistProvider`, error kinds
- [x] 1.3 `src/ai/prompts.ts`: prompts, JSON schemas and output validators (query, replies), with `MAX_BODY_CHARS` and quoted-history stripping
- [x] 1.4 `src/ai/anthropic.ts` and `src/ai/openai.ts`, loaded with `import()`, with typed error mapping
- [x] 1.5 `src/ai/mock.ts` for the web preview
- [x] 1.6 `src/shared/store.ts`: the `lg:assist` record (provider, model, key, consent) kept apart from settings, plus remove

- [x] 1.7 `src/ai/vault.ts`: encrypt the key at rest with a non-extractable AES-GCM key in IndexedDB

## 2. Settings and consent

- [x] 2.1 Assist card in `Settings.tsx`: provider (Off / OpenAI / Claude), key field, model select, consent text, Save, Remove key
- [x] 2.2 Request host permission on Save and remove it on Remove; check the key with a minimal request
- [x] 2.4 Advice to use a dedicated key with a monthly spend limit, with links to each provider's page
- [x] 2.3 `optional_host_permissions` in `public/manifest.json`; make sure `scripts/package-store.mjs` still passes

## 3. Assisted actions

- [x] 3.1 `useAssist` hook: availability, in-memory cache, footer status
- [x] 3.2 Search: "Ask" button and `Cmd/Ctrl+Enter` in `InboxHeader.tsx`
- [x] 3.3 Peek summary and the `Shift+S` key (`Peek.tsx`, `PeekParts.tsx`, `useInboxShortcuts.ts`)
- [x] 3.4 Suggest chips in the reply composer

## 4. Disclosures

- [x] 4.1 `privacy.html`: what goes to OpenAI or Anthropic and when, key storage, links to provider policies; remove "no third parties"
- [x] 4.2 `store/listing.md`: description, permission justifications, data disclosures, OAuth data-flow answer, demo video steps; remove the CASA-exemption claim
- [x] 4.3 Add an Assist section to the README

## 5. Verification

- [x] 5.1 Unit tests: validators, prompt building and truncation, consent gating, key record round-trip
- [x] 5.2 Extension test: the background worker never calls a provider host
- [x] 5.3 `npm test`, `npm run build`, `npm run test:sites`, and check the popup chunk size is unchanged with Assist off
- [x] 5.4 Web preview check: all three actions with the mock, at every popup size, in light and dark
