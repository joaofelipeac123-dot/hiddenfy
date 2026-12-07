// Server-only crypto helpers for storing Shopify credentials at rest.
// Uses AES-256-GCM with a 32-byte key from SHOPIFY_ENCRYPTION_KEY (base64).
// Naming: *.server.ts — the `server-only` package is not used in this project
// (see eslint no-restricted-imports rule).
// Payload format: "v1:<iv-b64>:<auth-tag-b64>:<ciphertext-b64>".
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const KEY_LENGTH_BYTES = 32;
const PAYLOAD_VERSION = "v1";

function getKey(): Buffer {
  const raw = process.env["SHOPIFY_ENCRYPTION_KEY"];
  if (!raw) {
    throw new Error(
      "Missing environment variable: SHOPIFY_ENCRYPTION_KEY. " +
        "Generate one with: openssl rand -base64 32",
    );
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== KEY_LENGTH_BYTES) {
    throw new Error(
      "SHOPIFY_ENCRYPTION_KEY must be a base64-encoded 32-byte key " +
        `(decoded length: ${key.length}). Generate one with: openssl rand -base64 32`,
    );
  }
  return key;
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    PAYLOAD_VERSION,
    iv.toString("base64"),
    tag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(":");
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(":");
  const ivB64 = parts[1];
  const tagB64 = parts[2];
  const ciphertextB64 = parts[3];
  if (parts[0] !== PAYLOAD_VERSION || !ivB64 || !tagB64 || !ciphertextB64) {
    throw new Error('Invalid encrypted payload: expected format "v1:<iv>:<tag>:<ciphertext>".');
  }
  const decipher = createDecipheriv(ALGORITHM, getKey(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextB64, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
