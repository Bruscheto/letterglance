import { useEffect, useRef } from "react";
import { announceArrivals } from "../extension/messages.ts";
import { EMPTY_GLANCE, isSettled, shouldNotify } from "../shared/glance.ts";
import { playMailSound } from "../shared/mailSound.ts";
import { inQuietHours } from "../shared/model.ts";
import type { MailSource, Message } from "../shared/types.ts";

/**
 * Chimes for new mail that passes the Notifications setting. With "Needs you", an arrival whose sender history is
 * still being looked up waits for it; one that never settles is left to the worker, which notifies with a fallback.
 */
export function useArrivalChime(mail: MailSource): void {
  const { settings, accounts, messages, freshIds, glance, source } = mail;
  const previousFresh = useRef(freshIds);
  const waiting = useRef<string[]>([]);
  useEffect(() => {
    const previous = previousFresh.current;
    previousFresh.current = freshIds;
    if (settings.notify === "off" || inQuietHours(settings)) {
      waiting.current = [];
      return;
    }
    const notifying = new Set(accounts.filter((a) => a.notify).map((a) => a.id));
    const contextOf = (m: Message) => glance[m.accountId] ?? EMPTY_GLANCE;
    const candidates = messages.filter((m) => notifying.has(m.accountId)
      && (waiting.current.includes(m.id) || (freshIds.includes(m.id) && !previous.includes(m.id))));
    const unsettled = settings.notify === "needs" ? candidates.filter((m) => !isSettled([m], contextOf(m))) : [];
    waiting.current = unsettled.map((m) => m.id);
    const arrived = candidates.filter((m) => !unsettled.includes(m) && shouldNotify(m, settings.notify, contextOf(m))).map((m) => m.id);
    if (!arrived.length) return;
    // In the extension the worker chimes and rocks the toolbar icon, so mail it also noticed chimes once.
    if (source === "gmail") announceArrivals(arrived, settings.mailSound);
    else playMailSound(settings.mailSound);
  }, [freshIds, messages, glance, source, settings, accounts]);
}
