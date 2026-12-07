import { afterEach, describe, expect, it, vi } from "vitest";

import { clientCredentialsErrorMessage, requestClientCredentialsToken } from "./credentials.server";

const SHOP = "minha-loja.myshopify.com";
const originalFetch = globalThis.fetch;

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("clientCredentialsErrorMessage", () => {
  it("explica organização diferente (shop_not_permitted)", () => {
    expect(
      clientCredentialsErrorMessage(400, "Oauth error shop_not_permitted: Client credentials ..."),
    ).toMatch(/mesma organização/);
  });

  it("credenciais inválidas", () => {
    expect(clientCredentialsErrorMessage(401, "")).toMatch(/Client ID ou Client Secret inválidos/);
    expect(clientCredentialsErrorMessage(400, "invalid_client")).toMatch(/inválidos/);
  });

  it("loja inexistente e fallback genérico", () => {
    expect(clientCredentialsErrorMessage(404, "")).toMatch(/Loja não encontrada/);
    expect(clientCredentialsErrorMessage(500, "boom")).toBe(
      "A Shopify não emitiu o token de acesso (HTTP 500: boom).",
    );
  });
});

describe("requestClientCredentialsToken", () => {
  it("envia grant_type=client_credentials e devolve o token", async () => {
    const fetchMock = mockFetch(200, {
      access_token: "shpat_x",
      scope: "read_products,write_themes",
      expires_in: 86399,
    });
    const token = await requestClientCredentialsToken(
      "https://Minha-Loja.myshopify.com/",
      "id",
      "s",
    );
    expect(token).toEqual({
      access_token: "shpat_x",
      scope: "read_products,write_themes",
      expires_in: 86399,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://${SHOP}/admin/oauth/access_token`);
    expect(init.method).toBe("POST");
    const params = new URLSearchParams(init.body as string);
    expect(params.get("grant_type")).toBe("client_credentials");
    expect(params.get("client_id")).toBe("id");
    expect(params.get("client_secret")).toBe("s");
  });

  it("traduz a recusa da Shopify para pt-BR sem vazar o secret", async () => {
    mockFetch(400, {
      error: "shop_not_permitted",
      error_description: "Client credentials cannot be performed on this shop.",
    });
    await expect(requestClientCredentialsToken(SHOP, "id", "segredo")).rejects.toThrow(
      /mesma organização/,
    );
    try {
      await requestClientCredentialsToken(SHOP, "id", "segredo");
    } catch (e) {
      expect((e as Error).message).not.toContain("segredo");
    }
  });

  it("rejeita domínio inválido antes de chamar a rede", async () => {
    const fetchMock = mockFetch(200, {});
    await expect(requestClientCredentialsToken("minhaloja.com.br", "id", "s")).rejects.toThrow(
      /Domínio de loja Shopify inválido/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falha de rede vira mensagem amigável", async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(requestClientCredentialsToken(SHOP, "id", "s")).rejects.toThrow(
      /Não foi possível conectar à Shopify/,
    );
  });
});
