import { Popup } from "./popup/Popup.jsx";
import { useGmailMail } from "./gmail/useGmailMail.js";

export function GmailInbox() {
  const mail = useGmailMail();
  return <Popup mail={mail} />;
}
