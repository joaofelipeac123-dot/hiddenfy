import { describe, expect, it } from "vitest";

import {
  cleanDomainHost,
  connectionDomainAfterConnect,
  isValidShopDomain,
  shopUrl,
} from "./domains";

describe("cleanDomainHost", () => {
  it("remove esquema, barra final e caixa", () => {
    expect(cleanDomainHost(" HTTPS://Loja.MyShopify.com/// ")).toBe("loja.myshopify.com");
  });

  it("mantém subdomínios intactos", () => {
    expect(cleanDomainHost("checkout.minhaloja.com")).toBe("checkout.minhaloja.com");
  });
});

describe("isValidShopDomain", () => {
  it("aceita host myshopify, domínio próprio e subdomínio", () => {
    expect(isValidShopDomain("loja.myshopify.com")).toBe(true);
    expect(isValidShopDomain("minhaloja.com")).toBe(true);
    expect(isValidShopDomain("checkout.minhaloja.com")).toBe(true);
    expect(isValidShopDomain("a-b.c-d.com.br")).toBe(true);
  });

  it("rejeita vazio, caminho, esquema residual e espaços", () => {
    expect(isValidShopDomain("")).toBe(false);
    expect(isValidShopDomain("loja.myshopify.com/cart")).toBe(false);
    expect(isValidShopDomain("https://loja.myshopify.com")).toBe(false);
    expect(isValidShopDomain("loja myshopify com")).toBe(false);
    expect(isValidShopDomain(".loja.com")).toBe(false);
  });
});

describe("shopUrl", () => {
  it("monta a base https a partir do host", () => {
    expect(shopUrl("loja.myshopify.com")).toBe("https://loja.myshopify.com");
  });

  it("normaliza esquema, barra final e caixa (defesa na publicação)", () => {
    expect(shopUrl(" HTTPS://Loja.MyShopify.com/// ")).toBe("https://loja.myshopify.com");
  });

  it("preserva subdomínio — arquitetura de checkout sem aviso de saída", () => {
    expect(shopUrl("checkout.minhaloja.com")).toBe("https://checkout.minhaloja.com");
  });

  it("lança erro claro para domínio vazio ou malformado", () => {
    expect(() => shopUrl("")).toThrow(/inválido/i);
    expect(() => shopUrl(null)).toThrow(/inválido/i);
    expect(() => shopUrl(undefined)).toThrow(/inválido/i);
    expect(() => shopUrl("loja.myshopify.com/checkout")).toThrow(/inválido/i);
    expect(() => shopUrl("https://")).toThrow(/inválido/i);
    expect(() => shopUrl("loja myshopify com")).toThrow(/inválido/i);
  });
});

describe("connectionDomainAfterConnect", () => {
  const f = connectionDomainAfterConnect;
  it("desconectou e conectou outra loja (domínio atual é myshopify antigo) → novo", () => {
    expect(
      f({
        current: "minhaloja.myshopify.com",
        previousShop: null,
        newShop: "checkout456.myshopify.com",
      }),
    ).toBe("checkout456.myshopify.com");
  });
  it("trocou a loja sem desconectar → novo, mesmo com domínio próprio", () => {
    expect(
      f({
        current: "checkout.loja.com",
        previousShop: "velha.myshopify.com",
        newShop: "nova.myshopify.com",
      }),
    ).toBe("nova.myshopify.com");
  });
  it("reconectou a mesma loja → preserva domínio próprio", () => {
    expect(
      f({
        current: "checkout.loja.com",
        previousShop: "loja.myshopify.com",
        newShop: "loja.myshopify.com",
      }),
    ).toBeNull();
  });
  it("reconectou a mesma loja com myshopify antigo gravado → corrige", () => {
    expect(
      f({
        current: "velha.myshopify.com",
        previousShop: "nova.myshopify.com",
        newShop: "nova.myshopify.com",
      }),
    ).toBe("nova.myshopify.com");
  });
  it("sem loja anterior e domínio próprio → preserva", () => {
    expect(
      f({ current: "checkout.loja.com", previousShop: null, newShop: "loja.myshopify.com" }),
    ).toBeNull();
  });
  it("mesmo host já gravado → nada", () => {
    expect(
      f({ current: "loja.myshopify.com", previousShop: null, newShop: "loja.myshopify.com" }),
    ).toBeNull();
  });
});
