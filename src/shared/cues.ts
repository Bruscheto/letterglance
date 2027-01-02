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
  /\bsteam guard code\b/i,
  /\bcode\s+(you('ll|’ll)?\s+need\s+)?to\s+(sign|log)[- ]?in\b/i,
  /\b(\d|four|five|six|seven|eight)[- ]digit\s+(\w+\s+){0,2}(pass)?(code|pin)\b/i,
  /\bPIN(\s+(is|number))?\s*:?\s*\d{4,}\b/,
  /验证码|校验码|动态码|动态密码|登录码|一次性(密码|代码)|驗證碼/,
];
/** Also printed on tickets, coupons and doors, so these need a second sign that the user is signing in. */
const MAYBE_CODE = /\b(confirmation|security|access|activation|temporary)\s+(pass)?(code|pin)\b|\b(your|this) (\w+ ){0,3}(code|pin) (is|expires)\b|确认码|安全码/i;
const SIGNING_IN = /\b(enter|expires?|valid for|didn['’]t request|did not request|(don['’]t|do not|never) share|sign(ing)?[- ]in|log(ging)?[- ]in|log[- ]?in page|verify)\b|输入|有效|过期|登录|请勿(泄露|告诉|分享)|不要(泄露|告诉|分享)/i;
/** Unlike access or activation codes, hardly ever a coupon, so these count in list mail too. */
const CONFIRMATION_CODE = /\b(confirmation|security)\s+(pass)?(code|pin)\b|确认码|安全码/i;
/** Four to eight digits that aren't a year, or two groups of three. */
const CODE_DIGITS = /\b(?!(?:19|20)\d\d\b)\d{4,8}\b|\b\d{3}[ -]\d{3}\b/;
/** Capitals and digits mixed, as in E7K42M or KQZ-4TR. */
const CODE_MIXED = /\b(?=[A-Z-]*\d)(?=[\d-]*[A-Z])(?:[A-Z\d]{5,8}|[A-Z\d]{3}-[A-Z\d]{3})\b/;

const ACTION = [
  /\b(verify|confirm|activate|validate)\s+(your|this)\s+(\w+\s+)?(e-?mail|account|identity|business|address|registration|phone|status|eligibility|device)\b/i,
  /\bfinish\s+(updating|changing|setting up|creating)\s+your\s+(\w+\s+)?(e-?mail|account)\b/i,
  /\btried to create an account for you\b/i,
  /\b(finish|complete)\s+(verifying|your\s+(\w+\s+)?(verification|registration|sign-?up|enrol+ment))\b/i,
  /\b(link|invitation|invite)\b[^.!?]{0,30}\bexpir(es?|ing)\b/i,
  /验证(你|您)的(邮箱|电子邮件|账号|账户|帐号|身份|手机)|(完成|进行)(邮箱|账号|账户|身份|学生)?验证/,
  /(链接|邀请)[^。！？]{0,20}(过期|失效)/,
];
/** Common in running text, so only a subject counts. */
const ACTION_SUBJECT = /\baction (is )?(required|needed)\b|\b(response|reply|signature) (is )?(required|requested|needed)\b|需要(你|您)(处理|操作|回复|确认)|请尽快(处理|回复|确认)/i;

/** A link that signs the user in. It lapses like a code. Bills and notices also say where to log in, so the subject has to be about it. */
const SIGN_IN_LINK = /\b(magic|sign[- ]?in|log[- ]?in)\s+link\b|\blink\s+(below\s+)?to\s+(finish\s+)?(sign|log)(ing)?[- ]?in\b|登录链接|链接[^。！？]{0,6}登录/i;
const SIGN_IN_SUBJECT = /(?<!\bnew\s)\b(sign|log)(ing)?[- ]?in\b|\bmagic link\b|登录(?!提醒|通知)/i;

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

/** What the list knows of a message without opening it. */
export const textOf = (message: CueMessage): string => `${message.subject}\n${message.snippet}`;

/** Holds a code, used up or not. Such a message is judged here and never sent to an Assist provider. */
export function hasCode(message: CueMessage): boolean {
  const text = textOf(message);
  const named = CODE.some((pattern) => pattern.test(text));
  if (!message.bulk) return named || (MAYBE_CODE.test(text) && SIGNING_IN.test(text));
  // List mail also writes about codes, so it has to show one.
  if (named) return CODE_DIGITS.test(text) || CODE_MIXED.test(text);
  return CONFIRMATION_CODE.test(text) && SIGNING_IN.test(text) && CODE_DIGITS.test(text);
}

const CODE_LABEL = String.raw`(?:(?<!\b(?:promo|promotion|coupon|discount|referral|gift|zip|postal|post|area|country|booking|order)\s)\b(?:(?:pass)?code|pin|otp|password)\b|验证码|校验码|动态码|动态密码|登录码|确认码|安全码|驗證碼|一次性(?:密码|代码))`;
const WRAP = String.raw`[\s"'“”‘’「」【】\[\]()（）*:：]*`;
/** "Your code is", "enter this code on the sign-in page:", "验证码为", right before the code. */
const LABEL_BEFORE = new RegExp(String.raw`${CODE_LABEL}(?:[^\n.,!?;，。！？；\d]{0,60}(?:\bis\b|为|是|[:：]))?${WRAP}$`, "i");
/** The same words can lead to a support line instead. */
const OTHER_NUMBER = /\b(call|phone|support|order|account (number|id))\b|电话|客服|热线|订单/i;
const VERB_BEFORE = new RegExp(String.raw`(?:\b(?:enter|use|type)\s|输入)${WRAP}$`, "i");
/** "… is your sign-in code", "…是您的验证码", right after it. */
const LABEL_AFTER = new RegExp(String.raw`^${WRAP}(?:is|为|是)\s*(?:your|the|an?|你的|您的)[^\n.!?。！？]{0,40}?${CODE_LABEL}`, "i");
/** Anything shaped like a code: two groups of three, 4 to 10 digits that aren't a year, or capitals and digits mixed. */
const CODE_SHAPE = /(?<![\w#$€£¥+.@/-])(?:\d{3}[ -]\d{3}(?![ -]?\d)|(?!(?:19|20)\d\d(?!\d))\d{4,10}|(?=[A-Z-]*\d)(?=[\d-]*[A-Z])(?:[A-Z\d]{5,8}|[A-Z\d]{3}-[A-Z\d]{3}))(?![\w@/-]|[.,:]\d)/g;
/** How far around a possible code its label can be. */
const LABEL_REACH = 120;

/**
 * The code to copy from a message that hasCode(), ready to paste, or null unless exactly one fits: copying the
 * wrong number is worse than offering none. The words around a number decide; failing that, a line of its own does.
 */
export function codeIn(source: string): string | null {
  // Google writes G-482913 and takes the digits alone. Some senders space the digits out.
  const text = source.replace(/\bG-(?=\d{6}\b)/g, "")
    .replace(/^[^\S\n]*\d(?:[^\S\n]\d){3,7}[^\S\n]*$/gm, (line) => line.replace(/\s/g, ""));
  const labelled = new Set<string>();
  const alone = new Set<string>();
  for (const match of text.matchAll(CODE_SHAPE)) {
    const [shape] = match;
    const end = match.index + shape.length;
    const code = /^[\d -]+$/.test(shape) ? shape.replace(/\D/g, "") : shape;
    const before = text.slice(Math.max(0, match.index - LABEL_REACH), match.index);
    const after = text.slice(end, end + LABEL_REACH);
    const label = before.match(LABEL_BEFORE)?.[0];
    if ((label && !OTHER_NUMBER.test(label)) || VERB_BEFORE.test(before) || LABEL_AFTER.test(after)) labelled.add(code);
    else if (/(^|\n)[^\S\n]*$/.test(before) && /^[^\S\n]*(\n|$)/.test(after)) alone.add(code);
  }
  const found = labelled.size ? labelled : alone;
  return found.size === 1 ? [...found][0] : null;
}

/** Why the message's own words say it needs the user now, or null once the time it gives is over. */
export function cueIn(message: CueMessage, now: number): Cue | null {
  const text = textOf(message);
  const age = now - message.receivedAt;
  const life = statedLife(text);
  if (hasCode(message)) return age < (life ?? CODE_LIFE_MS) ? "code" : null;
  // List mail borrows these phrases to be opened.
  if (message.bulk) return null;
  if (SIGN_IN_LINK.test(text) && SIGN_IN_SUBJECT.test(message.subject) && age < (life ?? CODE_LIFE_MS)) return "action";
  if (!(ACTION.some((pattern) => pattern.test(text)) || ACTION_SUBJECT.test(message.subject))) return null;
  return life === undefined || age < life ? "action" : null;
}
