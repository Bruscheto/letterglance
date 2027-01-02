/** What the inline styles of mail HTML say about its text. Style sheets are not read. */
import { safeHref } from "./links.ts";
import type { Mark } from "./drafts.ts";

export const DEFAULT_SIZE = 16;
const SIZE_WORDS: Record<string, number> = { "xx-small": 9, "x-small": 10, small: 13, medium: 16, large: 18, "x-large": 24, "xx-large": 32 };
const FONT_SIZES = [10, 13, 16, 18, 24, 32, 48];
const POINT = 4 / 3;
/** Smaller than this is a preheader, not text. */
export const LEGIBLE = 3;
const MAX_ALT = 120;
export const ICON_SIZE = 48;

export const styleOf = (element: Element): string => element.getAttribute("style") || "";

/** The value of an inline style, the last one if it is given twice. */
export function styleValue(style: string, property: string): string | undefined {
  const values = [...style.matchAll(new RegExp(`(?:^|;)\\s*${property}\\s*:([^;]+)`, "gi"))];
  return values.at(-1)?.[1].trim().toLowerCase();
}

function toPixels(value: string, parent: number): number | undefined {
  const [, number, unit] = value.match(/^(-?[\d.]+)(px|pt|r?em|%)?/) ?? [];
  if (number === undefined) return SIZE_WORDS[value.split(" ")[0]];
  const amount = Number(number);
  switch (unit) {
    case "pt": return amount * POINT;
    case "em": return amount * parent;
    case "rem": return amount * DEFAULT_SIZE;
    case "%": return (amount / 100) * parent;
    default: return amount;
  }
}

export function fontSize(element: Element, style: string, parent: number): number {
  const value = styleValue(style, "font-size") ?? styleValue(style, "font")?.match(/[\d.]+(?:px|pt|r?em|%)/)?.[0];
  if (value) return toPixels(value, parent) ?? parent;
  const attribute = element.tagName === "FONT" && element.getAttribute("size")?.match(/^[1-7]$/);
  return attribute ? FONT_SIZES[Number(attribute[0]) - 1] : parent;
}

export function markOf(element: Element, style: string, parent: Mark): Mark {
  const mark = { ...parent };
  const weight = styleValue(style, "font-weight");
  if (weight) mark.bold = /^bold|^[6-9]00/.test(weight) || (/inherit/.test(weight) && parent.bold) || undefined;
  const slant = styleValue(style, "font-style");
  if (slant) mark.italic = /italic|oblique/.test(slant) || undefined;
  if (/line-through/.test(styleValue(style, "text-decoration(?:-line)?") ?? "")) mark.strike = true;
  switch (element.tagName) {
    case "B": case "STRONG": case "DT": mark.bold = weight ? mark.bold : true; break;
    case "I": case "EM": case "CITE": mark.italic = slant ? mark.italic : true; break;
    case "S": case "DEL": case "STRIKE": mark.strike = true; break;
    case "CODE": case "KBD": case "SAMP": case "TT": mark.code = true; break;
    case "A": mark.href = safeHref(element.getAttribute("href")) ?? parent.href; break;
  }
  return mark;
}

export const isZero = (value: string | undefined): boolean => value !== undefined && /^-?0(?![.\d])/.test(value);

/** Whether an element leaves space above or below it. Mail written by hand often has one div, or one tight p, per line. */
export function spaced(element: Element, style: string, side: "top" | "bottom"): boolean {
  const sides = (property: string) => {
    const values = (styleValue(style, property) ?? "").split(/\s+/);
    return styleValue(style, `${property}-${side}`) ?? (side === "bottom" ? values[2] ?? values[0] : values[0]) ?? "";
  };
  const padding = sides("padding");
  if (padding && !isZero(padding)) return true;
  const margin = sides("margin");
  if (margin && margin !== "auto") return !isZero(margin);
  if (element.tagName === "P") return !/^Mso(?!ListParagraph)/.test(element.className);
  // A class may add space, and its rules are not read.
  if (element.tagName === "DIV") return Boolean(element.className) && !/^(gmail|Mso|Wordsection|elementToProof)/i.test(element.className);
  return element.tagName !== "SPAN" && element.tagName !== "A";
}

/** Whether an inline box is set apart from the words beside it by space that the text lacks. Codes with one box per character stay whole. */
export function setApart(element: Element, style: string): boolean {
  if (!/display\s*:\s*inline-block/i.test(style)) return false;
  const text = element.textContent?.trim() ?? "";
  if (!text) return !isZero(styleValue(style, "width") ?? "0");
  const margin = (styleValue(style, "margin") ?? "0").split(/\s+/);
  const right = margin[1] ?? margin[0];
  const sides = [styleValue(style, "margin-left") ?? margin[3] ?? right, styleValue(style, "margin-right") ?? right];
  return text.length > 1 && sides.some((side) => !isZero(side) && side !== "auto");
}

/** Text that only borrows the line breaks of <pre>, in the font of the rest of the message. */
export const isProse = (style: string): boolean => {
  const font = styleValue(style, "font-family");
  return Boolean(font && !/mono|courier|consol|menlo/.test(font));
};

/** A link drawn as a button, by itself or by the table cell around it. */
export function looksLikeButton(link: Element): boolean {
  const drawn = (element: Element) => {
    const style = styleOf(element);
    const fill = styleValue(style, "background(?:-color)?") ?? element.getAttribute("bgcolor")?.toLowerCase();
    const border = styleValue(style, "border");
    return Boolean(fill && !/^(transparent|none|inherit|initial|#fff(fff)?\b|white\b|rgba?\(255, ?255, ?255)/.test(fill))
      || Boolean(border && !/^(0|none)/.test(border));
  };
  if (/\b(btn|button|cta)\b/i.test(link.className.replace(/[_-]/g, " ")) || link.getAttribute("role") === "button" || drawn(link)) return true;
  const cell = link.closest("td");
  return Boolean(cell && cell.textContent?.trim() === link.textContent?.trim() && drawn(cell));
}

/** A width or height given in pixels, or NaN. */
export const pixels = (element: Element, side: "width" | "height"): number =>
  Number.parseFloat(styleValue(styleOf(element), side)?.match(/^[\d.]+px/)?.[0] ?? element.getAttribute(side)?.match(/^\d+(?:px)?$/)?.[0] ?? "NaN");

/** A picture's description, when it stands for words: an emoji, or the only content of a link. Logos, icons and file names don't. */
export function pictureText(image: Element, mark: Mark): string {
  const alt = image.getAttribute("alt")?.trim() ?? "";
  if (/^\p{Extended_Pictographic}/u.test(alt) && alt.length <= 12) return alt;
  const link = mark.href ? image.closest("a") : null;
  if (!link || link.textContent?.trim() || alt.length > MAX_ALT || /\blogo\b|^\S*[_.]\S*$|^(gif|image|img|photo|picture|banner|icon|dec|decorative( image)?)$/i.test(alt)) return "";
  return Math.min(pixels(image, "width") || Infinity, pixels(image, "height") || Infinity) <= ICON_SIZE ? "" : alt;
}

