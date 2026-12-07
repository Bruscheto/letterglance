# Letterglance

A browser-previewable prototype for a Gmail notification popup. Scan unread messages by account, mark a message as read, or undo the action. The demo uses local sample messages and resets on refresh.

## Run locally

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite.

## Verify

```sh
npm run build
npm run test:sites
```

The tests cover static asset serving, routing, and build packaging.
