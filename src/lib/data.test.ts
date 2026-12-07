import { beforeEach, describe, expect, it } from "vitest";

import {
  cleanDomain,
  comparePrices,
  computeStats,
  mapUrl,
  money,
  samePrice,
  type Match,
  type Variant,
} from "./data";

describe("cleanDomain", () => {
  it("remove https:// e barra final", () => {
    expect(cleanDomain("https://minhavitrine.com.br/")).toBe("minhavitrine.com.br");
  });

  it("aceita domínio sem protocolo", () => {
    expect(cleanDomain("minhavitrine.com.br")).toBe("minhavitrine.com.br");
  });

  it("remove http://, múltiplas barras e normaliza para minúsculas", () => {
    expect(cleanDomain("  HTTP://Loja.MyShopify.com///  ")).toBe("loja.myshopify.com");
  });
});

describe("samePrice", () => {
  it("considera iguais dentro da tolerância de centavo", () => {
    expect(samePrice(10.001, 10)).toBe(true);
    expect(samePrice(10, 10.05)).toBe(false);
    expect(samePrice(null, null)).toBe(true);
  });

  it("mesma moeda: compara normalmente", () => {
    expect(samePrice(10, 10, "BRL", "BRL")).toBe(true);
    expect(samePrice(10, 11, "BRL", "BRL")).toBe(false);
    expect(samePrice(10, 11, "USD", "usd")).toBe(false);
  });

  it("moedas diferentes: nunca é diferença de preço (sem FX)", () => {
    expect(samePrice(10, 999, "BRL", "USD")).toBe(true);
    expect(samePrice(10, 0.01, "BRL", "EUR")).toBe(true);
  });

  it("moeda ausente: comportamento numérico original preservado", () => {
    expect(samePrice(10, 11, null, "USD")).toBe(false);
    expect(samePrice(10, 11, undefined, undefined)).toBe(false);
    expect(samePrice(10, 10, "BRL", null)).toBe(true);
  });
});

describe("comparePrices", () => {
  it("retorna equal/different conforme a tolerância", () => {
    expect(comparePrices(10, 10, "BRL", "BRL")).toBe("equal");
    expect(comparePrices(10, 10.1, "BRL", "BRL")).toBe("different");
    expect(comparePrices(null, 10, "BRL", "BRL")).toBe("equal");
  });

  it("retorna incomparable para moedas distintas", () => {
    expect(comparePrices(10, 10, "BRL", "USD")).toBe("incomparable");
    expect(comparePrices(null, null, "BRL", "USD")).toBe("incomparable");
  });

  it("sem moedas cai no comportamento numérico", () => {
    expect(comparePrices(10, 11)).toBe("different");
    expect(comparePrices(10, 11, null, null)).toBe("different");
    expect(comparePrices(10, 10)).toBe("equal");
  });
});

describe("money", () => {
  it("formata BRL com R$", () => {
    expect(money(1234.5, "BRL")).toContain("1.234,50");
    expect(money(1234.5, "BRL")).toContain("R$");
  });

  it("formata USD com símbolo $", () => {
    expect(money(1234.5, "USD")).toContain("1.234,50");
    expect(money(1234.5, "USD")).toContain("$");
  });

  it("formata EUR com símbolo €", () => {
    expect(money(99.9, "EUR")).toContain("99,90");
    expect(money(99.9, "EUR")).toContain("€");
  });

  it("moeda ausente usa BRL (compat com conexões antigas)", () => {
    expect(money(10)).toBe(money(10, "BRL"));
    expect(money(10, null)).toBe(money(10, "BRL"));
    expect(money(10, "")).toBe(money(10, "BRL"));
  });

  it("null retorna tração", () => {
    expect(money(null, "USD")).toBe("—");
    expect(money(null)).toBe("—");
  });

  it("código ISO inválido não lança e mostra o código", () => {
    expect(money(10, "XYZQ")).toContain("10,00");
    expect(money(10, "XYZQ")).toContain("XYZQ");
  });
});

describe("mapUrl", () => {
  const original = import.meta.env["VITE_SUPABASE_URL"];

  beforeEach(() => {
    import.meta.env["VITE_SUPABASE_URL"] = "https://proj.supabase.co/";
  });

  it("monta a URL pública do objeto no bucket mappings", () => {
    expect(mapUrl("abc-123")).toBe(
      "https://proj.supabase.co/storage/v1/object/public/mappings/mapping_abc-123.json",
    );
  });

  it("lança erro claro quando a env não está configurada", () => {
    import.meta.env["VITE_SUPABASE_URL"] = "";
    expect(() => mapUrl("abc-123")).toThrow("VITE_SUPABASE_URL");
  });

  it("restaura a env original", () => {
    import.meta.env["VITE_SUPABASE_URL"] = original;
  });
});

function variant(over: Partial<Variant>): Variant {
  return {
    id: crypto.randomUUID(),
    connection_id: crypto.randomUUID(),
    side: "vitrine",
    product_id: "1",
    product_title: "Camiseta",
    product_handle: "camiseta",
    variant_id: "100",
    variant_title: "M",
    option1: "M",
    option2: null,
    option3: null,
    sku: "SKU-1",
    price: 50,
    image_url: null,
    synced_at: new Date().toISOString(),
    ...over,
  };
}

describe("computeStats", () => {
  it("conta total, casadas, sem par e preço diferente", () => {
    const v1 = variant({ variant_id: "1" });
    const v2 = variant({ variant_id: "2" });
    const v3 = variant({ variant_id: "3" });
    const c1 = variant({ side: "checkout", variant_id: "10", price: 50 });
    const c2 = variant({ side: "checkout", variant_id: "20", price: 60 });
    const matches: Match[] = [
      {
        id: crypto.randomUUID(),
        connection_id: v1.connection_id,
        vitrine_variant_id: "1",
        checkout_variant_id: "10",
        source: "auto",
        created_at: new Date().toISOString(),
      },
      {
        id: crypto.randomUUID(),
        connection_id: v1.connection_id,
        vitrine_variant_id: "2",
        checkout_variant_id: "20",
        source: "manual",
        created_at: new Date().toISOString(),
      },
    ];

    const stats = computeStats([v1, v2, v3], [c1, c2], matches);
    expect(stats).toEqual({ total: 3, matched: 2, unmatched: 1, priceDiff: 1, incomparable: 0 });
  });

  it("mesmas moedas: conta diferença de preço normalmente", () => {
    const v1 = variant({ variant_id: "1", price: 50 });
    const c1 = variant({ side: "checkout", variant_id: "10", price: 60 });
    const matches: Match[] = [
      {
        id: crypto.randomUUID(),
        connection_id: v1.connection_id,
        vitrine_variant_id: "1",
        checkout_variant_id: "10",
        source: "auto",
        created_at: new Date().toISOString(),
      },
    ];
    const stats = computeStats([v1], [c1], matches, { vitrine: "BRL", checkout: "BRL" });
    expect(stats.priceDiff).toBe(1);
    expect(stats.incomparable).toBe(0);
  });

  it("mesmas moedas e mesmo preço: sem diferença", () => {
    const v1 = variant({ variant_id: "1", price: 50 });
    const c1 = variant({ side: "checkout", variant_id: "10", price: 50 });
    const matches: Match[] = [
      {
        id: crypto.randomUUID(),
        connection_id: v1.connection_id,
        vitrine_variant_id: "1",
        checkout_variant_id: "10",
        source: "auto",
        created_at: new Date().toISOString(),
      },
    ];
    const stats = computeStats([v1], [c1], matches, { vitrine: "USD", checkout: "USD" });
    expect(stats.priceDiff).toBe(0);
    expect(stats.incomparable).toBe(0);
  });

  it("moedas diferentes: não marca diferença, marca incomparable", () => {
    const v1 = variant({ variant_id: "1", price: 100 });
    const c1 = variant({ side: "checkout", variant_id: "10", price: 19.99 });
    const matches: Match[] = [
      {
        id: crypto.randomUUID(),
        connection_id: v1.connection_id,
        vitrine_variant_id: "1",
        checkout_variant_id: "10",
        source: "auto",
        created_at: new Date().toISOString(),
      },
    ];
    const stats = computeStats([v1], [c1], matches, { vitrine: "BRL", checkout: "USD" });
    expect(stats.priceDiff).toBe(0);
    expect(stats.incomparable).toBe(1);
    expect(stats.matched).toBe(1);
  });

  it("moeda ausente: compara pelo valor numérico (compat legado)", () => {
    const v1 = variant({ variant_id: "1", price: 100 });
    const c1 = variant({ side: "checkout", variant_id: "10", price: 100 });
    const matches: Match[] = [
      {
        id: crypto.randomUUID(),
        connection_id: v1.connection_id,
        vitrine_variant_id: "1",
        checkout_variant_id: "10",
        source: "auto",
        created_at: new Date().toISOString(),
      },
    ];
    const stats = computeStats([v1], [c1], matches, { vitrine: null, checkout: null });
    expect(stats.priceDiff).toBe(0);
    expect(stats.incomparable).toBe(0);
    // Sem quarto argumento (conexão antiga): idem.
    expect(computeStats([v1], [c1], matches)).toEqual({
      total: 1,
      matched: 1,
      unmatched: 0,
      priceDiff: 0,
      incomparable: 0,
    });
  });
});
