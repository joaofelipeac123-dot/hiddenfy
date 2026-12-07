import { createHmac } from "node:crypto";

import { afterEach, describe, expect, it } from "vitest";

import {
  buildAuthorizeUrl,
  missingRequiredScopes,
  normalizeShop,
  validateCallbackHmac,
} from "./oauth.server";

const CLIENT_ID = "test-client-id";
const CLIENT_SECRET = "test-client-secret";
const APP_URL = "https://dashboard.example.com";
const TIMESTAMP = 1791300000;
const NOW_MS = TIMESTAMP * 1000;

const ORIGINAL_ENV = {
  SHOPIFY_CLIENT_ID: process.env["SHOPIFY_CLIENT_ID"],
  SHOPIFY_CLIENT_SECRET: process.env["SHOPIFY_CLIENT_SECRET"],
  APP_URL: process.env["APP_URL"],
};

function setEnv() {
  process.env["SHOPIFY_CLIENT_ID"] = CLIENT_ID;
  process.env["SHOPIFY_CLIENT_SECRET"] = CLIENT_SECRET;
  process.env["APP_URL"] = APP_URL;
}

afterEach(() => {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("normalizeShop", () => {
  it("normaliza URL completa para o domínio myshopify", () => {
    expect(normalizeShop("https://Loja.Exemplo.MyShopify.com/admin/apps")).toBe(
      "loja.exemplo.myshopify.com",
    );
  });

  it("aceita domínio puro", () => {
    expect(normalizeShop("loja.myshopify.com")).toBe("loja.myshopify.com");
  });

  it("rejeita domínios que não são myshopify.com", () => {
    expect(() => normalizeShop("evil.example.com")).toThrow("inválido");
    expect(() => normalizeShop("loja.myshopify.com.evil.com")).toThrow("inválido");
    expect(() => normalizeShop("")).toThrow("inválido");
  });
});

describe("buildAuthorizeUrl", () => {
  it("monta a URL com client_id, scope único read_products, redirect_uri e state", () => {
    setEnv();
    const url = new URL(buildAuthorizeUrl("loja.myshopify.com", "state-abc"));

    expect(url.origin + url.pathname).toBe("https://loja.myshopify.com/admin/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(url.searchParams.get("scope")).toBe("read_products");
    expect(url.searchParams.get("redirect_uri")).toBe(`${APP_URL}/api/shopify/oauth/callback`);
    expect(url.searchParams.get("state")).toBe("state-abc");
  });

  it("remove barra final do APP_URL no redirect_uri", () => {
    setEnv();
    process.env["APP_URL"] = "https://dashboard.example.com/";
    const url = new URL(buildAuthorizeUrl("loja.myshopify.com", "s"));
    expect(url.searchParams.get("redirect_uri")).toBe(`${APP_URL}/api/shopify/oauth/callback`);
  });

  it("lança quando as envs obrigatórias não existem", () => {
    delete process.env["SHOPIFY_CLIENT_ID"];
    expect(() => buildAuthorizeUrl("loja.myshopify.com", "s")).toThrow("SHOPIFY_CLIENT_ID");
  });
});

describe("validateCallbackHmac", () => {
  // Mensagem construída manualmente (literal), independente da implementação:
  // params ordenados alfabeticamente, juntados com &, valores sem encoding extra.
  function fixtureHmac(params: Record<string, string>): string {
    const message = Object.keys(params)
      .sort()
      .map((key) => `${key}=${params[key]}`)
      .join("&");
    return createHmac("sha256", CLIENT_SECRET).update(message).digest("hex");
  }

  function fixture(overrides: Record<string, string> = {}): Record<string, string> {
    const params = {
      code: "auth-code-123",
      shop: "loja.myshopify.com",
      state: "state-abc",
      timestamp: String(TIMESTAMP),
      ...overrides,
    };
    return { ...params, hmac: fixtureHmac(params) };
  }

  it("aceita um HMAC válido", () => {
    expect(validateCallbackHmac(fixture(), CLIENT_SECRET, NOW_MS)).toBe(true);
  });

  it("é independente da ordem de chegada dos parâmetros", () => {
    const valid = fixture();
    const shuffled: Record<string, string> = {};
    for (const key of ["hmac", "timestamp", "state", "shop", "code"]) {
      const value = valid[key];
      if (value !== undefined) shuffled[key] = value;
    }
    expect(validateCallbackHmac(shuffled, CLIENT_SECRET, NOW_MS)).toBe(true);
  });

  it("rejeita parâmetro adulterado", () => {
    const params = fixture();
    params["shop"] = "outra-loja.myshopify.com";
    expect(validateCallbackHmac(params, CLIENT_SECRET, NOW_MS)).toBe(false);
  });

  it("rejeita secret diferente", () => {
    expect(validateCallbackHmac(fixture(), "other-secret", NOW_MS)).toBe(false);
  });

  it("rejeita ausência de hmac", () => {
    const { hmac: _hmac, ...withoutHmac } = fixture();
    expect(validateCallbackHmac(withoutHmac, CLIENT_SECRET, NOW_MS)).toBe(false);
  });

  it("rejeita timestamp fora da tolerância de 90s", () => {
    const params = fixture();
    const tooOld = validateCallbackHmac(params, CLIENT_SECRET, NOW_MS + 91_000);
    const tooNew = validateCallbackHmac(params, CLIENT_SECRET, NOW_MS - 91_000);
    const insideWindow = validateCallbackHmac(params, CLIENT_SECRET, NOW_MS + 89_000);
    expect(tooOld).toBe(false);
    expect(tooNew).toBe(false);
    expect(insideWindow).toBe(true);
  });

  it("rejeita timestamp não numérico", () => {
    const params = fixture({ timestamp: "not-a-number" });
    expect(validateCallbackHmac(params, CLIENT_SECRET, NOW_MS)).toBe(false);
  });
});

describe("missingRequiredScopes", () => {
  it("retorna vazio quando read_products foi concedido", () => {
    expect(missingRequiredScopes("read_products")).toEqual([]);
    expect(missingRequiredScopes("read_orders, read_products")).toEqual([]);
  });

  it("acusa read_products ausente ou escopo vazio", () => {
    expect(missingRequiredScopes("read_orders")).toEqual(["read_products"]);
    expect(missingRequiredScopes("")).toEqual(["read_products"]);
    expect(missingRequiredScopes(null)).toEqual(["read_products"]);
    expect(missingRequiredScopes(undefined)).toEqual(["read_products"]);
  });
});
