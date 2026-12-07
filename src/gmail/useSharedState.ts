import { useEffect, useState } from "react";
import { migrateLegacyStorage, readShared, subscribeShared } from "../shared/store.ts";
import type { SharedState } from "../shared/store.ts";

/** Shared extension state, kept live: every write (here, in the worker or on a sign-in page) flows back in. */
export function useSharedState(): SharedState | null {
  const [state, setState] = useState<SharedState | null>(null);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeShared((changed) => setState((prev) => (prev ? { ...prev, ...changed } : prev)));
    migrateLegacyStorage()
      .then(readShared)
      .then((shared) => active && setState(shared))
      .catch((error: unknown) => console.error("Letterglance could not read its saved state", error));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return state;
}
