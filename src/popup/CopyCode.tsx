import { useEffect, useState } from "react";
import { Check, Copy } from "@phosphor-icons/react";
import { useI18n } from "../i18n/react.tsx";

const SHOWN_MS = 2000;

/** Copies a sign-in code without opening its message. */
export function CopyCode({ code }: { code: string }) {
  const { t } = useI18n();
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  useEffect(() => {
    if (!result) return undefined;
    const timer = setTimeout(() => setResult(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [result]);

  const copy = () => {
    navigator.clipboard.writeText(code).then(() => setResult("copied"), () => setResult("failed"));
  };
  const label = t(result === "copied" ? "code.copied" : result === "failed" ? "code.failed" : "code.copy", { code });
  return (
    <button type="button" className="copy-code" onClick={copy}>
      {result === "copied" ? <Check size={14} weight="bold" aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      <span aria-live="polite">{label}</span>
    </button>
  );
}
