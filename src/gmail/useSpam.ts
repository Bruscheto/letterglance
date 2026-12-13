import { useEffect, useState } from "react";
import { readSpamMatches, touchesSpam } from "./spam.ts";
import type { Account, SpamMatch } from "../shared/types.ts";

/** Spam the background worker matched. It lives in session storage only, so this follows that and keeps no copy to fix up. */
export function useSpam(accounts: Account[], enabled: boolean, initial: SpamMatch[]): SpamMatch[] {
  const [matches, setMatches] = useState(initial);
  const ids = accounts.map((a) => a.id).join("\n");
  useEffect(() => {
    let active = true;
    const read = () => {
      readSpamMatches(ids ? ids.split("\n") : []).then((next) => {
        if (active) setMatches(next);
      }).catch((error: unknown) => console.warn("Letterglance could not read matches in spam", error));
    };
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "session" && touchesSpam(changes)) read();
    };
    read();
    chrome.storage.onChanged.addListener(listener);
    return () => {
      active = false;
      chrome.storage.onChanged.removeListener(listener);
    };
  }, [ids]);
  const connected = new Set(accounts.map((a) => a.id));
  return enabled ? matches.filter((m) => connected.has(m.accountId)).sort((a, b) => b.receivedAt - a.receivedAt) : [];
}
