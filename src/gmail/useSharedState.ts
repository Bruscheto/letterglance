import { useEffect, useState } from "react";
import { readShared, subscribeShared } from "../shared/store.ts";
import type { SharedState } from "../shared/store.ts";

/** Shared extension state, kept live: every write (here, in the worker or on a sign-in page) flows back in. */
export function useSharedState(initial: SharedState): SharedState {
  const [state, setState] = useState(initial);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeShared((changed) => setState((prev) => ({ ...prev, ...changed })));
    // Catch any write that landed between the startup read and this subscription.
    readShared()
      .then((shared) => active && setState(shared))
      .catch((error: unknown) => console.error("Letterglance could not read its saved state", error));
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return state;
}
