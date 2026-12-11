## Why
Two accounts can return the same Gmail message ID. Popup state keyed by that ID alone can target the wrong message. Slow reads and unbounded search history also outlive their useful context.

## What Changes
Scope popup identity by account, release completed requests, limit search history and invalidate account caches on removal. Coordinate refresh with pagination and read independent startup caches together. Add repeatable browser tests and startup measurements using synthetic mail.

## Impact
Gmail popup, shared session storage, snooze alarms and worker badge accounting. Keep provider IDs unchanged at Gmail boundaries. No changes to pending drafts, mail retention policy or external services.
