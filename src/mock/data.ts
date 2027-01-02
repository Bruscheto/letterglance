import type { Account, Message, SpamMatch } from "../shared/types.ts";

/** A sample message, timed relative to when the prototype loads. `read` mail only shows in Starred and search. */
export interface SampleMessage extends Omit<Message, "receivedAt" | "threadId" | "unread" | "attachment"> {
  /** The name of the attached file. */
  attachment?: string;
  ago: number;
  read?: boolean;
}

/** A sample message in the prototype's inbox; `done` records how it was cleared. */
export interface MockMessage extends Omit<Message, "attachment"> {
  attachment?: string;
  done: "read" | "archived" | "snoozed" | "trashed" | null;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const MOCK_ACCOUNTS: Account[] = [
  { id: "work", label: "Work", email: "alex@lumen.studio", color: "blue", badge: true, notify: true },
  { id: "personal", label: "Personal", email: "alex.rivera@gmail.com", color: "green", badge: true, notify: true },
  { id: "shop", label: "Side project", email: "hello@ovenlight.shop", color: "amber", badge: true, notify: true },
];

const MESSAGES: SampleMessage[] = [
  {
    id: "m0", automated: true, accountId: "personal", ago: 6 * MIN, unsubscribe: "https://fieldnote.app/email-preferences",
    from: { name: "Fieldnote Accounts", email: "no-reply@fieldnote.app" },
    subject: "Verify your email",
    snippet: "Welcome to Fieldnote! To finish setting up your account, verify your email address or enter the verification code: 915492",
    body: [
      "Hi Alex,",
      "Welcome to Fieldnote! To finish setting up your account, please verify your email address by clicking the link below.",
      [{ text: "Verify your email", href: "https://accounts.fieldnote.app/verify?token=demo" }],
      "Or enter the verification code: 915492",
      "For your security, do not share this one-time code with anyone. We will never ask for it.",
      [{ text: "Questions? Visit " }, { text: "our help center", href: "https://help.fieldnote.app/" }, { text: "." }],
    ],
  },
  {
    id: "m1", accountId: "work", ago: 12 * MIN, starred: true,
    from: { name: "Priya Natarajan", email: "priya@lumen.studio" },
    recipients: [{ name: "Alex Rivera", email: "alex@lumen.studio" }, { name: "Marcus Webb", email: "marcus@lumen.studio" }, { name: "Dana Okafor", email: "dana@lumen.studio" }],
    subject: "Design review moved to Thursday",
    snippet: "Could we push the review to Thursday at 2? I'd like to fold in the onboarding changes first.",
    body: [
      "Hi Alex,",
      "Could we push the design review to Thursday at 2pm? I'd like to fold in the onboarding changes before we walk the team through it — the new first-run flow changes a few of the screens we planned to show.",
      "If Thursday doesn't work, Friday morning is open on my side too.",
      "Thanks,\nPriya",
    ],
  },
  {
    id: "m2", automated: true, accountId: "shop", ago: 25 * MIN,
    from: { name: "Ovenlight Orders", email: "orders@ovenlight.shop" },
    subject: "New order #1042 — Sourdough starter kit",
    snippet: "Mara K. ordered 1 × Sourdough starter kit. Ships to Portland, OR. Payment received.",
    body: [
      "You have a new order.",
      "1 × Sourdough starter kit\nShips to Portland, OR\nStandard shipping",
      "Fulfil this order within two business days to keep your shipping promise.",
    ],
  },
  {
    id: "m3", accountId: "personal", ago: 40 * MIN,
    from: { name: "Jamie Chen", email: "jamie.chen@gmail.com" },
    subject: "Saturday hike?",
    snippet: "Thinking Eagle Creek if the weather holds. Leave around 8, back by mid-afternoon?",
    body: [
      "Thinking Eagle Creek if the weather holds. We could leave around 8 and be back by mid-afternoon.",
      "I can drive. Bring the good snacks 🙂",
    ],
  },
  {
    id: "m4", accountId: "work", ago: 1 * HOUR + 5 * MIN, attachment: "Q1-roadmap-v3.pdf", to: ["design-team@lumen.studio"],
    from: { name: "Marcus Webb", email: "marcus@lumen.studio" },
    recipients: [{ name: "Design team", email: "design-team@lumen.studio" }],
    subject: "Re: Q1 roadmap draft",
    snippet: "Attached the revised version. I moved search to February and cut the export work for now.",
    body: [
      "Attached the revised version.",
      "Main changes: I moved search to February and cut the export work for now — it kept growing every time we scoped it. Happy to talk it through before Monday's planning.",
      "— Marcus",
    ],
  },
  {
    id: "m5", accountId: "personal", ago: 2 * HOUR, attachment: "12 photos",
    from: { name: "Ellen Rivera", email: "ellen.rivera@gmail.com" },
    subject: "Photos from the weekend",
    snippet: "Finally got these off my camera! The one of the dog by the lake is my favorite.",
    body: [
      "Finally got these off my camera! The one of the dog by the lake is my favorite.",
      "Let me know which ones you want printed.",
      "Love, Mom",
    ],
  },
  {
    id: "m6", automated: true, accountId: "work", ago: 3 * HOUR + 20 * MIN, unsubscribe: "mailto:product-digest-off@lumen.studio",
    from: { name: "Product Team", email: "product@lumen.studio" },
    subject: "Friday demo lineup",
    snippet: "Five teams are presenting this week. Slots are 10 minutes each, questions at the end.",
    body: [
      "Five teams are presenting this Friday. Slots are 10 minutes each with questions at the end.",
      "If you're presenting, add your link to the shared doc by Thursday noon.",
    ],
  },
  {
    id: "m7", accountId: "shop", ago: 5 * HOUR,
    from: { name: "Noah Park", email: "noah@corner-pantry.com" },
    subject: "Wholesale inquiry",
    snippet: "We run a small grocery in Eugene and would love to stock your starter kits. Do you offer wholesale?",
    body: [
      "Hi there,",
      "We run a small grocery in Eugene and would love to stock your starter kits. Do you offer wholesale pricing for orders of 24 or more?",
      "Best,\nNoah",
    ],
  },
  {
    id: "m8", accountId: "work", ago: DAY + 2 * HOUR, attachment: "Halden-SOW.pdf", starred: true, important: true,
    from: { name: "Sofia Alvarez", email: "sofia@haldenco.com" },
    subject: "Contract for the Halden project",
    snippet: "Here's the statement of work for review. We'd like to start the week of the 15th if possible.",
    body: [
      "Hi Alex,",
      "Here's the statement of work for review. We'd like to start the week of the 15th if that works for your team.",
      "Sofia",
    ],
  },
  {
    id: "m9", automated: true, accountId: "personal", ago: DAY + 6 * HOUR,
    from: { name: "Riverside Library", email: "holds@riverside-library.org" },
    subject: "Your hold is ready for pickup",
    snippet: "“The Overstory” is waiting at the front desk until Friday.",
    body: ["“The Overstory” is waiting for you at the front desk until Friday."],
  },
  {
    id: "m10", automated: true, accountId: "personal", ago: 2 * DAY + 3 * HOUR, unsubscribe: "https://greenleaf.farm/newsletter/leave",
    oneClick: { kind: "post", url: "https://greenleaf.farm/newsletter/leave" }, bulk: true, promotion: true,
    from: { name: "Greenleaf Farm Share", email: "hello@greenleaf.farm" },
    subject: "This week's harvest box",
    snippet: "Delicata squash, chard, apples, and the last of the honey. Pickup is Thursday 4–7.",
    body: ["Delicata squash, chard, apples, and the last of the honey.", "Pickup is Thursday from 4 to 7pm."],
  },
  {
    id: "m11", automated: true, accountId: "shop", ago: 2 * DAY + 5 * HOUR, unsubscribe: "mailto:leave@paperandpine.example?subject=unsubscribe",
    oneClick: { kind: "mail", to: "leave@paperandpine.example", subject: "unsubscribe", body: "" }, bulk: true, promotion: true,
    from: { name: "Paper & Pine", email: "news@paperandpine.example" },
    subject: "20% off gift boxes this week",
    snippet: "Kraft boxes, tissue and ribbon for small shops. The offer ends Sunday.",
    body: ["Kraft boxes, tissue and ribbon for small shops.", "Take 20% off every gift box until Sunday."],
  },
  {
    id: "r1", read: true, starred: true, accountId: "personal", ago: 4 * DAY,
    from: { name: "Harbor Air", email: "itinerary@harborair.example" }, automated: true,
    subject: "Your trip to Denver: confirmation HX7Q2L",
    snippet: "Thursday, 7:40 AM from PDX. Seat 14C. Check in opens 24 hours before departure.",
    body: ["Thursday, 7:40 AM from PDX to DEN. Seat 14C.", "Check in opens 24 hours before departure."],
  },
  {
    id: "r2", read: true, starred: true, accountId: "work", ago: 6 * DAY, attachment: "Lease-renewal-2027.pdf",
    from: { name: "Kendra Bell", email: "kendra@oakline-properties.com" },
    subject: "Studio lease renewal",
    snippet: "The renewal terms are attached. Rent stays the same if we sign before the 20th.",
    body: ["Hi Alex,", "The renewal terms are attached. Rent stays the same if we sign before the 20th.", "Kendra"],
  },
  {
    id: "r3", read: true, accountId: "personal", ago: 9 * DAY,
    from: { name: "Jamie Chen", email: "jamie.chen@gmail.com" },
    subject: "Trail map for Eagle Creek",
    snippet: "Here's the map I mentioned. The loop past Tunnel Falls is about 12 miles.",
    body: ["Here's the map I mentioned. The loop past Tunnel Falls is about 12 miles round trip."],
  },
];

/** Sample Gmail signatures, already as plain text; Personal has none. */
export const MOCK_SIGNATURES: Readonly<Record<string, string>> = {
  work: "Alex Rivera\nDesign Lead, Lumen Studio\nlumen.studio",
  shop: "Alex at Ovenlight\nSmall-batch bread, baked to order",
};

export const ARRIVING_MESSAGES: SampleMessage[] = [
  {
    id: "n1", accountId: "work", ago: 0,
    from: { name: "Dana Okafor", email: "dana@lumen.studio" },
    subject: "Quick question about the launch copy",
    snippet: "Do we say “inbox” or “mailbox” in the onboarding? I've seen both in the latest build.",
    body: ["Do we say “inbox” or “mailbox” in the onboarding? I've seen both in the latest build.", "Either is fine, just want us consistent."],
  },
  {
    id: "n2", accountId: "personal", ago: 0,
    from: { name: "Jamie Chen", email: "jamie.chen@gmail.com" },
    subject: "Re: Saturday hike?",
    snippet: "Forecast looks clear. I'll pick you up at 7:45.",
    body: ["Forecast looks clear. I'll pick you up at 7:45.", "Don't forget the trail pass."],
  },
  {
    id: "n3", accountId: "shop", ago: 0, automated: true,
    from: { name: "Ovenlight Orders", email: "orders@ovenlight.shop" },
    subject: "New order #1043 — Rye starter kit",
    snippet: "Sam P. ordered 2 × Rye starter kit. Ships to Seattle, WA. Payment received.",
    body: ["You have a new order.", "2 × Rye starter kit\nShips to Seattle, WA\nStandard shipping"],
  },
];

/** Sample mail in spam: a contact whose mail went there, and an interview request from a club Gmail can't confirm. */
const SPAM_MESSAGES: (SampleMessage & Pick<SpamMatch, "reason" | "trust">)[] = [
  {
    id: "s1", accountId: "personal", ago: 3 * HOUR, reason: "interview", trust: "unconfirmed",
    from: { name: "Campus Robotics Club", email: "hello@campusrobotics.example" },
    subject: "Interview for the build team",
    snippet: "Thanks for applying! Could you meet us for a short interview on Tuesday or Wednesday evening?",
    body: ["Hi Alex,", "Thanks for applying! Could you meet us for a short interview on Tuesday or Wednesday evening?", "Let us know which day works."],
  },
  {
    id: "s2", accountId: "work", ago: 2 * DAY, reason: "contact", trust: "confirmed",
    from: { name: "Marcus Webb", email: "marcus@lumen.studio" },
    subject: "Invoice template",
    snippet: "Here's the version we talked about.",
    body: ["Here's the version we talked about."],
  },
];

/** Addresses the sample user has written to, so their mail needs the user. Everyone else is a stranger. */
export const MOCK_CORRESPONDENTS: readonly string[] = ["priya@lumen.studio", "marcus@lumen.studio", "jamie.chen@gmail.com", "ellen.rivera@gmail.com"];

const addressOf = (accountId: string): string => MOCK_ACCOUNTS.find((a) => a.id === accountId)?.email ?? "";

export function withTimestamps(messages: SampleMessage[], now = Date.now()): MockMessage[] {
  return messages.map(({ ago, read, ...message }) => ({
    ...message,
    to: message.to ?? [addressOf(message.accountId)],
    threadId: message.id,
    receivedAt: now - ago,
    done: read ? "read" : null,
  }));
}

/** A message in spam with what the rule said about it; `message` is what lands in the inbox with "Not spam". */
export interface MockSpam {
  match: SpamMatch;
  message: MockMessage;
}

export function spamMessages(): MockSpam[] {
  return SPAM_MESSAGES.map(({ reason, trust, ...sample }) => {
    const [message] = withTimestamps([sample]);
    const { id, threadId, accountId, from, subject, receivedAt } = message;
    return { message, match: { id, threadId, accountId, from, subject, receivedAt, reason, trust } };
  });
}

export function initialMessages(): MockMessage[] {
  return withTimestamps(MESSAGES);
}
