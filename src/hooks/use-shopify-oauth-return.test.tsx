import { renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

import { parseShopifyReturnSearch, useShopifyOAuthReturn } from "./use-shopify-oauth-return";

beforeEach(() => {
  toastMock.success.mockReset();
  toastMock.error.mockReset();
});

describe("parseShopifyReturnSearch", () => {
  it("aceita apenas lados válidos e erro string", () => {
    expect(parseShopifyReturnSearch({ connected: "vitrine" })).toEqual({ connected: "vitrine" });
    expect(parseShopifyReturnSearch({ connected: "outro", shopify_error: 1 })).toEqual({});
    expect(parseShopifyReturnSearch({ shopify_error: "invalid_hmac" })).toEqual({
      shopify_error: "invalid_hmac",
    });
    expect(parseShopifyReturnSearch({})).toEqual({});
  });
});

describe("useShopifyOAuthReturn", () => {
  it("sucesso: toast, invalida e limpa os search params uma única vez (StrictMode)", () => {
    const clear = vi.fn();
    const onHandled = vi.fn();
    const { rerender } = renderHook(
      () => useShopifyOAuthReturn({ connected: "checkout" }, clear, onHandled),
      { wrapper: StrictMode },
    );
    rerender();
    expect(toastMock.success).toHaveBeenCalledTimes(1);
    expect(toastMock.success).toHaveBeenCalledWith("Loja Checkout conectada à Shopify.");
    expect(onHandled).toHaveBeenCalledTimes(1);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("erro: toast em pt-BR e limpa os search params", () => {
    const clear = vi.fn();
    renderHook(() => useShopifyOAuthReturn({ shopify_error: "invalid_state" }, clear));
    expect(toastMock.error).toHaveBeenCalledWith(
      expect.stringMatching(/expirado ou já utilizado/),
      expect.anything(),
    );
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("sem parâmetros: não faz nada", () => {
    const clear = vi.fn();
    renderHook(() => useShopifyOAuthReturn({}, clear));
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  });
});
