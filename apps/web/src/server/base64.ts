const PART = 3 * 8192;

export function toBase64(bytes: Uint8Array): string {
  let encoded = "";
  for (let at = 0; at < bytes.length; at += PART) {
    encoded += btoa(String.fromCharCode(...bytes.subarray(at, at + PART)));
  }
  return encoded;
}
