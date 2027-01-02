const encoder = new TextEncoder();
const NONCE_BYTES = 12;
const VERSION = "1";

export const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));

export const fromBase64 = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

async function keyFor(secret: string, purpose: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: encoder.encode(purpose) },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export type Sealer = {
  seal(text: string): Promise<string>;
  open(sealed: string): Promise<string | null>;
};

export function createSealer(secret: string | undefined, purpose: string): Sealer {
  const key = () => {
    if (secret === undefined) throw new Error("BETTER_AUTH_SECRET is not set");
    return keyFor(secret, purpose);
  };
  return {
    seal: async (text) => {
      const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
      const sealed = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: nonce },
        await key(),
        encoder.encode(text),
      );
      return [VERSION, toBase64(nonce), toBase64(new Uint8Array(sealed))].join(".");
    },
    open: async (sealed) => {
      const [version, nonce, text] = sealed.split(".");
      if (version !== VERSION || nonce === undefined || text === undefined) return null;
      const opening = await key();
      try {
        const opened = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: fromBase64(nonce) },
          opening,
          fromBase64(text),
        );
        return new TextDecoder().decode(opened);
      } catch {
        return null;
      }
    },
  };
}
