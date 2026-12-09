/** The typed text, then the signature after a blank line and the "-- " separator (unless it brings its own). */
export function withSignature(text: string, signature: string): string {
  const sign = signature.trim();
  if (!sign) return text;
  const separated = /^--\s*(\n|$)/.test(sign) ? sign : "-- \n" + sign;
  return text.trimEnd() + "\n\n" + separated;
}
