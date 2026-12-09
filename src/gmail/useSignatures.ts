import { useEffect, useState } from "react";
import { cachedSignature, loadSignature } from "./signature.ts";
import type { Account } from "../shared/types.ts";

/** Each account's Gmail signature as plain text: the session's copy at once, then Gmail's when that copy is stale. */
export function useSignatures(accounts: Account[]): Record<string, string> {
  const [signatures, setSignatures] = useState<Record<string, string>>({});

  const stamp = accounts.map((a) => `${a.id}:${a.email}`).join("\n");
  useEffect(() => {
    let current = true;
    for (const account of accounts) {
      const show = (text: string) => {
        if (current) setSignatures((prev) => (prev[account.id] === text ? prev : { ...prev, [account.id]: text }));
      };
      cachedSignature(account.id, account.email)
        .then((cached) => cached && show(cached.text))
        .then(() => loadSignature(account.id, account.email))
        .then(show)
        .catch((error: unknown) => console.warn("Letterglance could not read a Gmail signature", error));
    }
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when an account or its address changes
  }, [stamp]);

  return signatures;
}
