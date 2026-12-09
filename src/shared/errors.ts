/**
 * Errors Letterglance raises itself carry a dictionary key, so logic checks the class and the interface shows
 * the text in its own language. Errors from Gmail or a provider keep their message as received.
 */
import type { I18n, MessageKey, Params } from "../i18n/index.ts";
import { ENGLISH } from "../i18n/index.ts";

export class LocalizedError extends Error {
  readonly key: MessageKey;
  readonly params?: Params;

  constructor(key: MessageKey, params?: Params) {
    super(ENGLISH.t(key, params));
    this.key = key;
    this.params = params;
  }
}

/** The account's Google sign-in has to be renewed before its mail can be read. */
export class ReconnectError extends LocalizedError {
  constructor() {
    super("errors.reconnect");
  }
}

/** Chrome's own sign-in (the profile account) returned no token or refused. */
export class ChromeSigninError extends LocalizedError {
  constructor(detail: string) {
    super("errors.chromeSignin", { detail });
  }
}

/** Undo stopped a reply before it was sent. */
export class ReplyCancelledError extends LocalizedError {
  constructor() {
    super("status.replyCancelled");
  }
}

export function describeError(error: unknown, i18n: I18n): string {
  if (error instanceof LocalizedError) return i18n.t(error.key, error.params);
  if (error instanceof Error && error.message) return error.message;
  return i18n.t("errors.generic");
}
