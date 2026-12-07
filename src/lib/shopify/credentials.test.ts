import { describe, expect, it } from "vitest";

import {
  missingScopes,
  parseShopName,
  requiredScopesFor,
  shopDomainFromName,
  THEME_SCOPES,
} from "./credentials";

describe("parseShopName", () => {
  it("aceita URL completa, domínio ou só o nome", () => {
    expect(parseShopName("https://Minha-Loja.myshopify.com/admin/apps")).toBe("minha-loja");
    expect(parseShopName("minha-loja.myshopify.com")).toBe("minha-loja");
    expect(parseShopName("  minha-loja  ")).toBe("minha-loja");
    expect(parseShopName("")).toBe("");
  });

  it("mantém domínio próprio para o servidor rejeitar com mensagem clara", () => {
    expect(parseShopName("https://www.minhaloja.com.br/")).toBe("www.minhaloja.com.br");
  });
});

describe("shopDomainFromName", () => {
  it("monta o domínio .myshopify.com", () => {
    expect(shopDomainFromName("minha-loja")).toBe("minha-loja.myshopify.com");
    expect(shopDomainFromName("https://minha-loja.myshopify.com/")).toBe(
      "minha-loja.myshopify.com",
    );
    expect(shopDomainFromName("   ")).toBe("");
  });
});

describe("escopos por lado", () => {
  it("vitrine exige produtos + tema; checkout só produtos", () => {
    expect(requiredScopesFor("vitrine")).toEqual(["read_products", "read_themes", "write_themes"]);
    expect(requiredScopesFor("checkout")).toEqual(["read_products"]);
    expect(THEME_SCOPES).toEqual(["read_themes", "write_themes"]);
  });

  it("missingScopes compara com a string da Shopify", () => {
    expect(missingScopes("read_products, write_themes,read_themes", THEME_SCOPES)).toEqual([]);
    expect(missingScopes("read_products", requiredScopesFor("vitrine"))).toEqual([
      "read_themes",
      "write_themes",
    ]);
    expect(missingScopes(null, requiredScopesFor("checkout"))).toEqual(["read_products"]);
  });

  it("write_x concedido satisfaz read_x (Shopify só lista o write)", () => {
    expect(missingScopes("read_products,write_themes", requiredScopesFor("vitrine"))).toEqual([]);
    expect(missingScopes("write_products,write_themes", requiredScopesFor("vitrine"))).toEqual([]);
    expect(missingScopes("read_products,read_themes", THEME_SCOPES)).toEqual(["write_themes"]);
  });
});
