"use client";

import { useRef, useState } from "react";
import { decodeEmail } from "@/lib/email-obfuscate";

// With `encoded`, `text` is an encodeEmail() token, decoded only on click.
export function CopyButton({ text, encoded }: { text: string; encoded?: boolean }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  async function handleClick() {
    try {
      await navigator.clipboard.writeText(encoded ? decodeEmail(text) : text);
    } catch {
      return;
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  }

  return (
    <button
      type="button"
      className="btn btn--outline btn--sm"
      onClick={handleClick}
      aria-live="polite"
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
