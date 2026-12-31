/**
 * What a message says about itself: a code the user is waiting for, or something they must confirm before it
 * lapses. Only wording that is rarely anything else, in English and Chinese: a wider net of keywords caught
 * little more mail and raised many false alarms. Pure, with no AI and no network.
 */
import type { Message } from "./types.ts";

type CueMessage = Pick<Message, "subject" | "snippet" | "bulk" | "receivedAt">;

export type Cue = "code" | "action";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** How long a code counts when the message doesn't say. */
export const CODE_LIFE_MS = 30 * MINUTE_MS;

const CODE = [
  /\b(verification|authentication|authori[sz]ation|sign[- ]?in|log[- ]?in|one[- ]time|single[- ]use|two[- ]factor|2fa)\s+(pass)?(code|pin)\b/i,
  /\bone[- ]time pass(word|code)\b/i,
  /\bOTP\b/,
  /\b(\d|four|five|six|seven|eight)[- ]digit\s+(\w+\s+){0,2}(pass)?(code|pin)\b/i,
  /\bPIN(\s+(is|number))?\s*:?\s*\d{4,}\b/,
  /验证码|校验码|动态码|动态密码|登录码|一次性(密码|代码)|驗證碼/,
];
/** Also printed on tickets, coupons and doors, so these need a second sign that the user is signing in. */
const MAYBE_CODE = /\b(confirmation|security|access|activation|temporary)\s+(pass)?(code|pin)\b|\b(your|this) (\w+ ){0,3}(code|pin) (is|expires)\b|确认码|安全码/i;
const SIGNING_IN = /\b(enter|expires?|valid for|didn['’]t request|did not request|sign(ing)?[- ]in|log(ging)?[- ]in|log[- ]?in page|verify)\b|输入|有效|过期|登录/i;
/** Unlike access or activation codes, hardly ever a coupon, so these count in list mail too. */
const CONFIRMATION_CODE = /\b(confirmation|security)\s+(pass)?(code|pin)\b|确认码|安全码/i;
/** Four to eight digits that aren't a year, or two groups of three. */
const CODE_DIGITS = /\b(?!(?:19|20)\d\d\b)\d{4,8}\b|\b\d{3}[ -]\d{3}\b/;
/** Capitals and digits mixed, as in E7K42M or KQZ-4TR. */
const CODE_MIXED = /\b(?=[A-Z-]*\d)(?=[\d-]*[A-Z])(?:[A-Z\d]{5,8}|[A-Z\d]{3}-[A-Z\d]{3})\b/;

const ACTION = [
  /\b(verify|confirm|activate|validate)\s+(your|this)\s+(\w+\s+)?(e-?mail|account|identity|business|address|registration|phone|status|eligibility|device)\b/i,
  /\b(finish|complete)\s+(verifying|your\s+(\w+\s+)?(verification|registration|sign-?up|enrol+ment))\b/i,
  /\b(link|invitation|invite)\b[^.!?]{0,30}\bexpir(es?|ing)\b/i,
  /验证(你|您)的(邮箱|电子邮件|账号|账户|帐号|身份|手机)|(完成|进行)(邮箱|账号|账户|身份|学生)?验证/,
  /(链接|邀请)[^。！？]{0,20}(过期|失效)/,
];
/** Common in running text, so only a subject counts. */
const ACTION_SUBJECT = /\baction (is )?(required|needed)\b|\b(response|reply|signature) (is )?(required|requested|needed)\b|需要(你|您)(处理|操作|回复|确认)|请尽快(处理|回复|确认)/i;

const UNITS: readonly [RegExp, number][] = [[/^(m|分)/i, MINUTE_MS], [/^(h|小)/i, HOUR_MS], [/^(d|天)/i, DAY_MS]];
const LIFE = [
  /\b(?:expires?|expiring|valid)\s+(?:in|for|within)\s+(\d{1,3})\s*(minutes?|mins?|hours?|hrs?|days?)\b/i,
  /(\d{1,3})\s*(分钟|小时|天)(?:之)?内?(?:有效|后(?:过期|失效))/,
  /有效期(?:为|是|：|:)?\s*(\d{1,3})\s*(分钟|小时|天)/,
];

/** "Expires in 10 minutes", in milliseconds. */
function statedLife(text: string): number | undefined {
  const [, amount, unit] = LIFE.map((pattern) => text.match(pattern)).find(Boolean) ?? [];
  const size = unit && UNITS.find(([pattern]) => pattern.test(unit))?.[1];
  return size ? Number(amount) * size : undefined;
}

const textOf = (message: CueMessage): string => `${message.subject}\n${message.snippet}`;

/** Holds a code, used up or not. Such a message is judged here and never sent to an Assist provider. */
export function hasCode(message: CueMessage): boolean {
  const text = textOf(message);
  const named = CODE.some((pattern) => pattern.test(text));
  if (!message.bulk) return named || (MAYBE_CODE.test(text) && SIGNING_IN.test(text));
  // List mail also writes about codes, so it has to show one.
  if (named) return CODE_DIGITS.test(text) || CODE_MIXED.test(text);
  return CONFIRMATION_CODE.test(text) && SIGNING_IN.test(text) && CODE_DIGITS.test(text);
}

/** Why the message's own words say it needs the user now, or null once the time it gives is over. */
export function cueIn(message: CueMessage, now: number): Cue | null {
  const text = textOf(message);
  const age = now - message.receivedAt;
  const life = statedLife(text);
  if (hasCode(message)) return age < (life ?? CODE_LIFE_MS) ? "code" : null;
  // List mail borrows these phrases to be opened.
  if (message.bulk || !(ACTION.some((pattern) => pattern.test(text)) || ACTION_SUBJECT.test(message.subject))) return null;
  return life === undefined || age < life ? "action" : null;
}
