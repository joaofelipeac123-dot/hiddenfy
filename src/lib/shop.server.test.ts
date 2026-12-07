import { describe, expect, it } from "vitest";

import { normalize } from "./shop.server";

describe("normalize", () => {
  it("remove acentos, caixa e espaços duplicados", () => {
    expect(normalize("  Camiseta   É  DAS  ÁGUA ")).toBe("camiseta e das agua");
  });

  it("trata null e undefined como string vazia", () => {
    expect(normalize(null)).toBe("");
    expect(normalize(undefined)).toBe("");
  });
});
