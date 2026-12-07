import { Popup } from "./popup/Popup.tsx";
import { useGmailMail } from "./gmail/useGmailMail.ts";

export function GmailInbox() {
  const mail = useGmailMail();
  // Saved state takes a few milliseconds to read; render nothing rather than flash an empty inbox.
  return mail ? <Popup mail={mail} /> : null;
}
