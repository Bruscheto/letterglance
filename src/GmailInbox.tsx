import { Popup } from "./popup/Popup.tsx";
import { useDropBootPaint, useSaveBootPaint } from "./gmail/firstPaint.ts";
import { useGmailMail } from "./gmail/useGmailMail.ts";
import type { PopupStart } from "./gmail/startup.ts";

export function GmailInbox({ start }: { start: PopupStart }) {
  const mail = useGmailMail(start);
  useDropBootPaint();
  useSaveBootPaint(mail.status, mail.settings.size, mail.settings.theme);
  return <Popup mail={mail} assistStart={start.assist} />;
}
