"use client";

import { useSyncExternalStore } from "react";
import { decodeEmail } from "@/lib/email-obfuscate";

const noopSubscribe = () => () => {};

// False on the server and for the hydration pass, true from then on, so the
// address is only ever decoded in the browser.
function useHydrated() {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

export function EmailText({ encoded }: { encoded: string }) {
  const hydrated = useHydrated();
  if (hydrated) return decodeEmail(encoded);
  // Holds roughly the address's width so the row does not jump.
  const width = Math.floor((encoded.length * 3) / 4);
  return (
    <span
      aria-hidden
      style={{ display: "inline-block", minWidth: `${width}ch` }}
    >
      {" "}
      <noscript>Turn on JavaScript to see this email address.</noscript>
    </span>
  );
}

export function EmailLink({
  encoded,
  className,
  label,
  children,
}: {
  encoded: string;
  className?: string;
  label?: string;
  children?: React.ReactNode;
}) {
  const hydrated = useHydrated();
  return (
    <a
      href={hydrated ? `mailto:${decodeEmail(encoded)}` : undefined}
      className={className}
      aria-label={label}
    >
      {children ?? <EmailText encoded={encoded} />}
    </a>
  );
}
