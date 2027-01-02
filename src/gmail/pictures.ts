/** Which pictures in mail HTML are worth drawing, and where they come from. Nothing here loads one. */
import { ICON_SIZE, pixels, styleOf, styleValue } from "./mailStyle.ts";
import type { Picture, PictureAttachment } from "../shared/types.ts";

/** Pictures in these formats can't carry scripts or links of their own. */
export const PICTURE_TYPE = /^image\/(png|jpe?g|gif|webp)$/i;
const DATA_URL = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z\d+/=\s]+$/i;
/** Message bodies are kept in memory, so larger pictures written into the HTML are left out. */
const MAX_DATA_URL = 200_000;

export interface PictureSources {
  /** Pictures attached to the message, by Content-ID. */
  attached?: Map<string, PictureAttachment>;
  /** Also draw pictures on the sender's sites. Loading one tells the sender that the mail was opened. */
  remote?: boolean;
}

/** Spacers, tracking dots and icons aren't worth a line of their own. */
function isPicture(image: Element, alt: string): boolean {
  const sides = [pixels(image, "width"), pixels(image, "height")].filter((side) => !Number.isNaN(side));
  if (sides.some((side) => side <= ICON_SIZE)) return false;
  const sized = image.hasAttribute("width") || styleValue(styleOf(image), "(?:max-)?width") !== undefined;
  return Boolean(alt) || sized;
}

/** The picture to draw, "remote" if it is on the sender's site and may not be loaded, or null if there is nothing to see. */
export function readPicture(image: Element, href: string | undefined, { attached, remote }: PictureSources): Picture | "remote" | null {
  const source = image.getAttribute("src")?.trim() ?? "";
  const alt = image.getAttribute("alt")?.trim() ?? "";
  const size = (side: "width" | "height") => Math.round(pixels(image, side)) || undefined;
  const picture = { alt, ...(href && { href }), ...(size("width") && { width: size("width") }), ...(size("height") && { height: size("height") }) };
  if (/^cid:/i.test(source)) {
    const attachment = attached?.get(contentId(source.slice(4)));
    const isIcon = [size("width"), size("height")].some((side) => side !== undefined && side <= ICON_SIZE);
    return attachment && !isIcon ? { ...picture, attachment } : null;
  }
  if (!isPicture(image, alt)) return null;
  if (source.length <= MAX_DATA_URL && DATA_URL.test(source)) return { ...picture, src: source };
  if (!/^https?:\/\//i.test(source) || !URL.canParse(source)) return null;
  return remote ? { ...picture, src: source.replace(/^http:/i, "https:") } : "remote";
}

/** "<logo@example.com>" in a header is "cid:logo%40example.com" in the HTML. */
export function contentId(value: string): string {
  const id = value.trim().replace(/^<|>$/g, "");
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}
