import { describe, expect, it } from "vitest";

import {
  connectErrorMessage,
  formatScopes,
  shopifyConnectedMessage,
  shopifyErrorMessage,
  shopifyStatusInfo,
  syncModeLabel,
} from "./messages";

describe("shopifyErrorMessage", () => {
  it("traduz todos os códigos emitidos pelo callback OAuth", () => {
    for (const code of [
      "missing_params",
      "invalid_hmac",
      "invalid_shop",
      "invalid_state",
      "exchange_failed",
      "persist_failed",
      "not_connected",
      "callback_failed",
    ]) {
      expect(shopifyErrorMessage(code)).not.toBe(shopifyErrorMessage("__desconhecido__"));
    }
    expect(shopifyErrorMessage("invalid_state")).toMatch(/expirado ou já utilizado/);
  });

  it("usa mensagem genérica para código desconhecido", () => {
    expect(shopifyErrorMessage("xyz")).toBe("Não foi possível conectar a loja Shopify.");
  });
});

describe("shopifyConnectedMessage", () => {
  it("identifica o lado conectado", () => {
    expect(shopifyConnectedMessage("vitrine")).toBe("Loja Vitrine conectada à Shopify.");
    expect(shopifyConnectedMessage("checkout")).toBe("Loja Checkout conectada à Shopify.");
  });
});

describe("shopifyStatusInfo", () => {
  it("mapeia os status de shopify_stores", () => {
    expect(shopifyStatusInfo("connected")).toEqual({ label: "Conectada", tone: "success" });
    expect(shopifyStatusInfo("reauthorize")).toEqual({ label: "Reautorizar", tone: "warning" });
    expect(shopifyStatusInfo("error")).toEqual({ label: "Erro", tone: "destructive" });
    expect(shopifyStatusInfo("pending")).toEqual({ label: "Pendente", tone: "warning" });
  });

  it("sem loja: não conectada", () => {
    expect(shopifyStatusInfo(undefined)).toEqual({ label: "Não conectada", tone: "muted" });
    expect(shopifyStatusInfo(null).label).toBe("Não conectada");
  });
});

describe("syncModeLabel", () => {
  it("só usa a Admin API com status connected; senão fallback público", () => {
    expect(syncModeLabel("connected")).toBe("Sync via Shopify Admin API");
    expect(syncModeLabel("reauthorize")).toMatch(/products\.json/);
    expect(syncModeLabel(undefined)).toMatch(/products\.json/);
  });
});

describe("connectErrorMessage", () => {
  it("traduz env ausente no servidor", () => {
    expect(
      connectErrorMessage(new Error("Missing environment variable: SHOPIFY_CLIENT_ID")),
    ).toMatch(/não configurada no servidor/);
  });

  it("repassa mensagens já em pt-BR", () => {
    const msg = "Domínio de loja Shopify inválido (esperado: loja.myshopify.com).";
    expect(connectErrorMessage(new Error(msg))).toBe(msg);
  });
});

describe("formatScopes", () => {
  it("formata lista de escopos ou traço", () => {
    expect(formatScopes("read_products,read_orders")).toBe("read_products, read_orders");
    expect(formatScopes(null)).toBe("—");
    expect(formatScopes("")).toBe("—");
  });
});
