import { useId } from "react";

/** The Letterglance mark: a letter whose bottom edge is the account sorting bar. Mirrors public/icon.svg. */
export function LogoMark({ size = 16, className = "" }: { size?: number; className?: string }) {
  const clip = useId();
  return (
    <svg className={"logo-mark " + className} width={size} height={size} viewBox="0 0 128 128" aria-hidden="true">
      <defs><clipPath id={clip}><rect x="22" y="32" width="84" height="64" rx="9" /></clipPath></defs>
      <rect x="4" y="4" width="120" height="120" rx="28" fill="#24272C" />
      <g clipPath={`url(#${clip})`}>
        <rect x="22" y="32" width="84" height="64" fill="#fff" />
        <rect x="22" y="82" width="26" height="14" fill="#4A78D6" />
        <rect x="51" y="82" width="26" height="14" fill="#389870" />
        <rect x="80" y="82" width="26" height="14" fill="#CF9628" />
      </g>
      <path d="M32 41 64 62 96 41" fill="none" stroke="#24272C" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
