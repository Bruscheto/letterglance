/** Domain types shared by the popup, the background worker, the sign-in pages and both mail sources. */

export type AccountColor = "blue" | "green" | "amber" | "violet";

/** An account as stored. Its id is its address. */
export interface Account {
  id: string;
  email: string;
  label: string;
  color: AccountColor;
  badge: boolean;
  notify: boolean;
}

export type AccountStatus = "ok" | "reconnect";

export interface AccountView extends Account {
  status: AccountStatus;
  unread: number;
  /** The Gmail signature of the account's address as plain text, added to replies; absent or "" for none. */
  signature?: string;
}

export interface Sender {
  name: string;
  email: string;
}

export interface Segment {
  text: string;
  href?: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
}

/** A part of a message that is more than a plain paragraph. */
export type Block = (
  /** `small` is fine print: footers, signatures, the header of a forwarded message. */
  | { kind: "text"; segments: Segment[]; small?: boolean }
  | { kind: "heading"; segments: Segment[]; level: 1 | 2 }
  /** One paragraph of a list item. Only the first carries a marker: "•" or the item's number. */
  | { kind: "item"; segments: Segment[]; depth: number; marker?: string }
  | { kind: "table"; rows: Segment[][][]; head?: boolean }
  | { kind: "pre"; text: string }
  | { kind: "rule" }
  /** Side by side, as the sender put them. */
  | { kind: "pictures"; items: Picture[] }
) & {
  /** How many levels deep the part is quoted. */
  quote?: number;
};

/** Sample mail uses plain strings; Gmail bodies arrive as segments, or as blocks where the layout matters. */
/** A picture attached to the message, which Gmail hands out by this id. */
export interface PictureAttachment { id: string; type: string }
export interface Picture {
  /** Its address, or the picture itself as a data URL. */
  src?: string;
  attachment?: PictureAttachment;
  alt: string;
  href?: string;
  width?: number;
  height?: number;
}
export type Paragraph = string | Segment[] | Block;

export interface Attachment {
  name: string;
  /** Bytes, when Gmail reports it. */
  size?: number;
}

/** A way to unsubscribe without opening a page: a request to the sender's site, or an email to the sender. */
export type OneClick =
  | { kind: "post"; url: string }
  | { kind: "mail"; to: string; subject: string; body: string };

export interface Message {
  id: string;
  threadId?: string;
  accountId: string;
  from: Sender;
  subject: string;
  snippet: string;
  receivedAt: number;
  /** Inbox mail is unread; Starred and search results can hold read mail, marked `false`. */
  unread?: boolean;
  starred?: boolean;
  /** Files are attached. */
  attachment?: boolean;
  attachments?: Attachment[];
  automated?: boolean;
  body?: Paragraph[];
  /** The message is longer than `body`. */
  bodyTruncated?: boolean;
  /** The body with the pictures on the sender's sites. */
  pictured?: Paragraph[];
  /** The List-Unsubscribe target: a web page when the sender offers one, otherwise a mailto: address. */
  unsubscribe?: string;
  /** Set only when Gmail confirmed the sender, so a forged message can't choose where the request goes. */
  oneClick?: OneClick;
  /** Addresses in To, lowercased: tells mail sent to the user from Cc, Bcc and list mail. */
  to?: string[];
  /** Everyone in To and Cc with their names, the user included, for replying to all. */
  recipients?: Sender[];
  /** List mail: it has a List-Id or List-Unsubscribe header. */
  bulk?: boolean;
  /** Gmail filed it under promotions, social, updates or forums. It often files personal replies there too. */
  filed?: boolean;
  /** Gmail filed it under promotions. */
  promotion?: boolean;
  /** Gmail's Important label. */
  important?: boolean;
  /** It answers an earlier message: it has an In-Reply-To or References header. */
  reply?: boolean;
  /** Sent by an autoresponder, such as an out-of-office note. */
  autoReply?: boolean;
  /** Headers a reply needs to land in the same thread. */
  replyTo?: string;
  rfcId?: string;
  references?: string;
}

/** Exactly who a reply goes to. `all` records the choice, so an undone reply comes back with it. */
export interface ReplyTarget {
  all: boolean;
  to: Sender[];
  cc: Sender[];
}

/** Why a message in spam may be for the user: they have written to the sender, or it is about an interview. */
export type SpamReason = "contact" | "interview";
/** Gmail's own check of the sender's domain. */
export type SpamTrust = "confirmed" | "unconfirmed" | "failed";

/** A message in spam that may be for the user. Never its text: the user reads that in Gmail. */
export interface SpamMatch {
  id: string;
  threadId?: string;
  accountId: string;
  from: Sender;
  subject: string;
  receivedAt: number;
  reason: SpamReason;
  trust: SpamTrust;
}

export type SenderMark = "always" | "never";

/** Per account: everything needsYou() needs besides the message itself. */
export interface GlanceContext {
  /** The account's own addresses, lowercased. */
  self: string[];
  /** Sender address to "the user has sent mail to them". Missing: not looked up yet. */
  sent: Record<string, boolean>;
  /** Sender address to "the user starred mail from them". Missing: not looked up yet. */
  starred: Record<string, boolean>;
  /** Assist needs both the account's own addresses and its excluded senders before it can send a preview. */
  exclusionsReady: boolean;
  always: string[];
  never: string[];
}

export interface MessageBody {
  paragraphs: Paragraph[];
  attachments: Attachment[];
  /** The message is longer than `paragraphs`. */
  truncated?: boolean;
  /** The same parts with the pictures on the sender's sites, if there are any. Drawing them tells the sender. */
  pictured?: Paragraph[];
}

/** Which list the inbox view shows: all unread, unread from people, or starred mail (read or not). */
export type ListMode = "inbox" | "people" | "starred";

export interface SearchState {
  query: string;
  loading: boolean;
  /** Matches from all of Gmail, read or not, newest first. */
  results: Message[];
  /** Accounts with older matches than `results` holds. */
  more: string[];
}

export type SizeId = "small" | "medium" | "large" | "xlarge";
export type Theme = "system" | "light" | "dark";
export type BadgeMode = "needs" | "all" | "people" | "off";
export type NotifyMode = "needs" | "all" | "people" | "off";

export interface Settings {
  size: SizeId;
  theme: Theme;
  badge: BadgeMode;
  notify: NotifyMode;
  mailSound: "yaru" | "ocean" | "oxygen";
  markOnOpen: boolean;
  /** Load the pictures on senders' sites without asking for each message. */
  showPictures: boolean;
  /** Look through new spam for mail that may be for the user. */
  checkSpam: boolean;
  seenHint: boolean;
  /** The introduction of the any-app shortcut was closed. */
  seenAnyApp: boolean;
  /** No notifications from quietFrom to quietTo (hours, 0–23, local time); the badge still updates. */
  quietHours: boolean;
  quietFrom: number;
  quietTo: number;
  /** Seconds a reply waits so Undo can stop it; 0 sends at once. */
  sendDelay: SendDelay;
  summaryLanguage: SummaryLanguage;
  summaryDetail: SummaryDetail;
  /** The user's own words added to summary and reply-suggestion prompts. */
  assistInstructions: string;
  /** "browser" follows Chrome's language. */
  interfaceLanguage: InterfaceLanguage;
}

/** Languages the interface is written in; "pseudo" exists only in development builds. */
export type Lang = "en" | "zh-Hans" | "pseudo";
export type InterfaceLanguage = "browser" | Lang;

export type SendDelay = 0 | 5 | 10 | 20 | 30;
/** "email": the language the email is written in. */
export type SummaryLanguage = "email" | "en" | "zh-Hans" | "zh-Hant" | "es" | "fr" | "de" | "ja" | "ko";
export type SummaryDetail = "brief" | "detailed";

export type SnoozeOptionId = "later" | "tomorrow" | "weekend" | "next-week";

export interface SnoozeOption {
  id: SnoozeOptionId;
  label: string;
  until: number;
}

export interface Toast {
  key: number;
  label: string;
  /** Info toasts confirm something; the rest offer Undo. */
  info?: boolean;
  /** How long an Undo toast stays, when it must outlast the usual time (a long Undo send window). */
  holdMs?: number;
}

/** A change Gmail didn't take, shown in every view until it is tried again or dismissed. */
export interface ActionFailure {
  key: number;
  text: string;
  /** Does the failed change again; absent when there is nothing left to repeat. */
  retry?: () => void;
  dismiss: () => void;
}

export type MailStatus = "unconfigured" | "onboarding" | "connecting" | "loading" | "ready";

export interface AuthState {
  error: string | null;
}

export interface Capabilities {
  archive: boolean;
  snooze: boolean;
  body: boolean;
}

export interface MailActions {
  connect(): void;
  cancelConnect(): void;
  refresh(): void;
  retry(): void;
  markRead(ids: string[]): void;
  archive(ids: string[]): void;
  /** Moves messages to Gmail's Trash, never deleting them for good. */
  trash(messages: Message[]): void;
  snooze(ids: string[], until: number): void;
  setStarred(ids: string[], starred: boolean): void;
  /** Sends after a short delay that Undo can cancel; rejects with ReplyCancelledError when it does. */
  reply(message: Message, text: string, target: ReplyTarget): Promise<void>;
  /** Asks the sender to stop, through `message.oneClick`. Rejects when the request could not be sent. */
  unsubscribe(message: Message): Promise<void>;
  /** Shows Starred from cache and reloads it when stale; `force` reloads regardless. */
  loadStarred(force?: boolean): void;
  /** Searches all of Gmail; an empty query clears the results. */
  search(query: string): void;
  undo(): void;
  dismissToast(): void;
  markSeen(id: string): void;
  receive(): void;
  addAccount(): void;
  reconnect(id: string): void;
  updateAccount(id: string, patch: Partial<Account>): void;
  moveAccount(id: string, delta: number): void;
  removeAccount(id: string): void;
  updateSettings(patch: Partial<Settings>): void;
  /** Saves a sender choice as a hidden Gmail label; null removes it. `messageId` is the message it was chosen on. */
  markSender(accountId: string, sender: Sender, mark: SenderMark | null, messageId?: string): void;
  /** Shows a notification, so the user can tell whether they get through. */
  testNotification(): void;
  /** Moves a message from spam to the inbox. */
  notSpam(match: SpamMatch): void;
  /** Needs-you messages the user has now seen, so the badge stops counting them. */
  markGlanced(ids: string[]): void;
  /** Loads older unread for these accounts; resolves with how many messages were added. */
  loadMore(accountIds: string[]): Promise<number>;
  loadBody?(message: Message): Promise<MessageBody>;
  /** A picture attached to the message, as a data URL. */
  loadPicture?(message: Message, picture: PictureAttachment): Promise<string>;
}

/** Everything the popup needs. The sample-mail prototype and real Gmail both produce this. */
/** A reply whose send was undone after the popup reopened: its text goes back into that message's reply box. */
export interface RestoredReply {
  key: number;
  messageId: string;
  text: string;
  /** It was going to everyone, not only the sender. */
  all: boolean;
}

export interface BackgroundCheck {
  /** When the background worker last read every account; null when it hasn't since Chrome started. */
  at: number | null;
  /** The label of an account the others are ahead of; null when all were read together. */
  behind: string | null;
}

export interface UnsentNotice {
  accountId: string;
  count: number;
  dismiss: () => void;
}

export interface MailSource {
  source: "mock" | "gmail";
  status: MailStatus;
  auth: AuthState;
  offline: boolean;
  refreshing: boolean;
  /** An account's mail is missing or too old to say "nothing needs you" from while it refreshes. */
  outdated: boolean;
  error: string | null;
  accounts: AccountView[];
  messages: Message[];
  /** Starred mail once loaded; unstarred mail stays listed with `starred: false` until the next load. */
  starred: Message[] | null;
  starredLoading: boolean;
  /** Accounts with older starred mail than `starred` holds. */
  starredMore: string[];
  search: SearchState | null;
  total: number;
  /** Accounts with more unread than the list holds. */
  moreIn: string[];
  loadingMore: boolean;
  lastChecked: number;
  freshIds: string[];
  canReceive: boolean;
  toast: Toast | null;
  failure?: ActionFailure | null;
  /** Accounts with replies that Chrome closed on before they were known to be sent. */
  unsent?: UnsentNotice[];
  settings: Settings;
  /** What the glance knows per account: own addresses, correspondents, sender choices. */
  glance: Record<string, GlanceContext>;
  /** Needs-you messages already seen in the popup this browser session. */
  glanced: string[];
  /** Mail in spam that may be for the user, newest first. */
  spam: SpamMatch[];
  backgroundCheck: BackgroundCheck;
  capabilities: Capabilities;
  actions: MailActions;
  restoredReply?: RestoredReply | null;
}
