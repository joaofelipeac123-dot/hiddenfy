// Renovação do token no modo "credenciais do lojista" (Fase 6) dentro de
// sync.server#ensureFreshToken. O caminho OAuth/refresh token (Fase 3) não muda.
import { randomBytes } from "node:crypto";

import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const ORIGINAL_KEY = process.env["SHOPIFY_ENCRYPTION_KEY"];
process.env["SHOPIFY_ENCRYPTION_KEY"] = randomBytes(32).toString("base64");

const updates = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock("@/integrations/supabase/client.server", () => {
  const chain = {
    update: (patch: Record<string, unknown>) => {
      updates.push(patch);
      return { eq: () => ({ eq: async () => ({ error: null }) }) };
    },
  };
  return { supabaseAdmin: { from: () => chain } };
});

const requestToken = vi.hoisted(() => vi.fn());
vi.mock("./credentials.server", () => ({ requestClientCredentialsToken: requestToken }));

import { decryptSecret, encryptSecret } from "./crypto.server";
import { ensureFreshToken, ShopifyAuthError } from "./sync.server";

afterAll(() => {
  if (ORIGINAL_KEY === undefined) delete process.env["SHOPIFY_ENCRYPTION_KEY"];
  else process.env["SHOPIFY_ENCRYPTION_KEY"] = ORIGINAL_KEY;
});

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "r1",
    connection_id: "c1",
    side: "vitrine",
    shop_domain: "minha-loja.myshopify.com",
    access_token_encrypted: encryptSecret("old-token"),
    refresh_token_encrypted: null,
    token_expires_at: new Date(Date.now() - 1000).toISOString(), // expirado
    scopes: "read_products,read_themes,write_themes",
    currency: "BRL",
    status: "connected",
    last_error: null,
    connected_at: null,
    created_at: "",
    auth_mode: "credentials",
    client_id: "cid",
    client_secret_encrypted: encryptSecret("csecret"),
    script_theme_id: null,
    script_theme_name: null,
    script_installed_at: null,
    ...overrides,
  } as Parameters<typeof ensureFreshToken>[0];
}

beforeEach(() => {
  updates.length = 0;
  requestToken.mockReset();
});

describe("ensureFreshToken (credenciais do lojista)", () => {
  it("token ainda válido: devolve sem chamar a Shopify", async () => {
    const r = row({ token_expires_at: new Date(Date.now() + 3_600_000).toISOString() });
    expect(await ensureFreshToken(r)).toBe("old-token");
    expect(requestToken).not.toHaveBeenCalled();
  });

  it("expirado: reemite com Client ID/Secret decifrados e grava o novo token cifrado", async () => {
    requestToken.mockResolvedValue({ access_token: "new-token", expires_in: 86399 });
    expect(await ensureFreshToken(row())).toBe("new-token");
    expect(requestToken).toHaveBeenCalledWith("minha-loja.myshopify.com", "cid", "csecret");
    const patch = updates.at(-1)!;
    expect(decryptSecret(patch["access_token_encrypted"] as string)).toBe("new-token");
    expect(patch["status"]).toBe("connected");
    expect(typeof patch["token_expires_at"]).toBe("string");
  });

  it("recusa da Shopify: marca reauthorize e lança ShopifyAuthError", async () => {
    requestToken.mockRejectedValue(new Error("inválidos"));
    await expect(ensureFreshToken(row())).rejects.toBeInstanceOf(ShopifyAuthError);
    expect(updates.at(-1)).toMatchObject({ status: "reauthorize" });
    expect(String(updates.at(-1)!["last_error"])).toMatch(/Client ID\/Secret/);
  });

  it("sem credenciais salvas: reauthorize sem chamar a rede", async () => {
    await expect(ensureFreshToken(row({ client_secret_encrypted: null }))).rejects.toBeInstanceOf(
      ShopifyAuthError,
    );
    expect(requestToken).not.toHaveBeenCalled();
    expect(updates.at(-1)).toMatchObject({ status: "reauthorize" });
  });
});
