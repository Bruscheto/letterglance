/**
 * Encrypts the Assist API key at rest. A non-extractable AES-GCM key lives in this extension's IndexedDB, so
 * chrome.storage.local only ever holds ciphertext. This keeps the key out of plain view in profile files and
 * backups; it does not stop malware that can read the whole Chrome profile.
 */

export interface SealedText {
  iv: string;
  data: string;
}

const DB_NAME = "letterglance-vault";
const STORE = "keys";
const KEY_ID = "assist";
const IV_BYTES = 12;

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export function generateVaultKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function seal(key: CryptoKey, plain: string): Promise<SealedText> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
  return { iv: toBase64(iv), data: toBase64(new Uint8Array(data)) };
}

/** Throws when the ciphertext was changed or the key is not the one that sealed it. */
export async function open(key: CryptoKey, sealed: SealedText): Promise<string> {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(sealed.iv) }, key, fromBase64(sealed.data));
  return new TextDecoder().decode(plain);
}

export function isSealed(value: unknown): value is SealedText {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.iv === "string" && typeof v.data === "string";
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDb(): Promise<IDBDatabase> {
  const req = indexedDB.open(DB_NAME, 1);
  req.onupgradeneeded = () => req.result.createObjectStore(STORE);
  return request(req);
}

/** The extension's vault key, created on first use. Read and create in one transaction, so two callers never race. */
export async function vaultKey(): Promise<CryptoKey> {
  const candidate = await generateVaultKey();
  const db = await openDb();
  try {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    const existing = await request(store.get(KEY_ID)) as CryptoKey | undefined;
    if (existing) return existing;
    await request(store.put(candidate, KEY_ID));
    return candidate;
  } finally {
    db.close();
  }
}
