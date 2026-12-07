import { Popup } from "./popup/Popup.tsx";
import { useGmailMail } from "./gmail/useGmailMail.ts";
import type { PopupStart } from "./gmail/startup.ts";

export function GmailInbox({ start }: { start: PopupStart }) {
  return <Popup mail={useGmailMail(start)} />;
}
