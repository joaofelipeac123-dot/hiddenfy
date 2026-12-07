import { afterEach, describe, expect, it } from "vitest";

import { decryptSecret, encryptSecret } from "./crypto.server";

const VALID_KEY = Buffer.alloc(32, 7).toString("base64");
const ORIGINAL_ENV = process.env["SHOPIFY_ENCRYPTION_KEY"];

afterEach(() => {
  if (ORIGINAL_ENV === undefined) delete process.env["SHOPIFY_ENCRYPTION_KEY"];
  else process.env["SHOPIFY_ENCRYPTION_KEY"] = ORIGINAL_ENV;
});

describe("encryptSecret/decryptSecret", () => {
  it("roundtrips a secret", () => {
    process.env["SHOPIFY_ENCRYPTION_KEY"] = VALID_KEY;
    const secret = "shpat_supersecret_123";
    expect(decryptSecret(encryptSecret(secret))).toBe(secret);
  });

  it("never stores the plaintext in the payload", () => {
    process.env["SHOPIFY_ENCRYPTION_KEY"] = VALID_KEY;
    const payload = encryptSecret("shpat_supersecret_123");
    expect(payload).not.toContain("shpat_supersecret_123");
    expect(payload.startsWith("v1:")).toBe(true);
  });

  it("produces a different payload per call (random IV)", () => {
    process.env["SHOPIFY_ENCRYPTION_KEY"] = VALID_KEY;
    expect(encryptSecret("same")).not.toBe(encryptSecret("same"));
  });

  it("rejects tampered ciphertext", () => {
    process.env["SHOPIFY_ENCRYPTION_KEY"] = VALID_KEY;
    const payload = encryptSecret("shpat_supersecret_123");
    const parts = payload.split(":");
    const ciphertextB64 = parts[3];
    if (!ciphertextB64) throw new Error("test setup: malformed payload");
    const tampered = Buffer.from(ciphertextB64, "base64");
    tampered.fill(0);
    parts[3] = tampered.toString("base64");
    expect(() => decryptSecret(parts.join(":"))).toThrow();
  });

  it("fails with a different key", () => {
    process.env["SHOPIFY_ENCRYPTION_KEY"] = VALID_KEY;
    const payload = encryptSecret("shpat_supersecret_123");
    process.env["SHOPIFY_ENCRYPTION_KEY"] = Buffer.alloc(32, 9).toString("base64");
    expect(() => decryptSecret(payload)).toThrow();
  });

  it("rejects malformed payloads", () => {
    process.env["SHOPIFY_ENCRYPTION_KEY"] = VALID_KEY;
    expect(() => decryptSecret("not-a-payload")).toThrow("Invalid encrypted payload");
    expect(() => decryptSecret("v2:a:b:c")).toThrow("Invalid encrypted payload");
  });

  it("throws a clear error when the env var is missing", () => {
    delete process.env["SHOPIFY_ENCRYPTION_KEY"];
    expect(() => encryptSecret("x")).toThrow("SHOPIFY_ENCRYPTION_KEY");
    expect(() => decryptSecret("v1:a:b:c")).toThrow("SHOPIFY_ENCRYPTION_KEY");
  });

  it("throws a clear error when the key is not 32 bytes", () => {
    process.env["SHOPIFY_ENCRYPTION_KEY"] = Buffer.alloc(16, 1).toString("base64");
    expect(() => encryptSecret("x")).toThrow("32-byte key");
  });
});
