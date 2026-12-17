// Keeps email addresses out of server responses: the server sends the
// encoded token and the browser decodes it after hydration. The key ships in
// client JS, so this stops harvesters that read HTML, not anyone running the
// page. public/503.html carries its own copy of the decoder.

const KEY = "ledger-tie-out";

function mix(bytes: Uint8Array): Uint8Array {
  return bytes.map((byte, i) => byte ^ KEY.charCodeAt(i % KEY.length));
}

export function encodeEmail(address: string): string {
  const bytes = mix(new TextEncoder().encode(address)).reverse();
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Returns "" for anything that does not decode to an address.
export function decodeEmail(encoded: string): string {
  try {
    const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0)).reverse();
    const address = new TextDecoder("utf-8", { fatal: true }).decode(mix(bytes));
    return /^[^\s@]+@[^\s@]+$/.test(address) ? address : "";
  } catch {
    return "";
  }
}
