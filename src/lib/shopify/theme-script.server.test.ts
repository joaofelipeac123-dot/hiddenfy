import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildExitFilterSnippet,
  EXIT_FILTER_SNIPPET_FILENAME,
  LAYOUT_FILENAME,
} from "./theme-script";
import { syncExitFilterSnippet } from "./theme-script.server";

// ---------------------------------------------------------------------------
// Testes do syncExitFilterSnippet: sincroniza SOMENTE o snippet gerenciado do
// filtro de saída (vinculo-exit-filter) no tema publicado da vitrine.
//
// Regras cobertas:
//  - ativado grava o snippet e injeta o render antes do <head>;
//  - o host vem SEMPRE do checkout_domain da conexão;
//  - desativado remove o snippet e o render do filtro, mas NÃO o snippet
//    principal de redirecionamento;
//  - idempotência: reexecutar não grava nada de novo;
//  - troca de domínio: o snippet é reescrito com o novo host;
//  - layout sem <html> recusável (sem gravações);
// ---------------------------------------------------------------------------

const syncMock = vi.hoisted(() => ({
  loadConnectedStore: vi.fn(),
  ensureFreshToken: vi.fn(),
  graphQl: vi.fn(),
  patchStoreQuietly: vi.fn(),
}));

vi.mock("./sync.server", () => ({
  loadConnectedStore: syncMock.loadConnectedStore,
  ensureFreshToken: syncMock.ensureFreshToken,
  graphQl: syncMock.graphQl,
  patchStoreQuietly: syncMock.patchStoreQuietly,
}));

const LAYOUT = `<!doctype html>
<html>
  <head><title>Loja</title></head>
  <body>{{ content_for_layout }}</body>
</html>
`;

const MAIN_SNIPPET = `{% raw %}
<script>var redirect = 1;</script>
{% endraw %}
`;

const CONN = "11111111-1111-4111-8111-111111111111";
const THEME_ID = "gid://shopify/OnlineStoreTheme/1";
const MAIN_SNIPPET_FILENAME = "snippets/vinculo-redirect.liquid";

const LAYOUT_WITH_FILTER = LAYOUT.replace(
  "<head>",
  "{% comment %}vinculo-exit-filter:start{% endcomment %}{% render 'vinculo-exit-filter' %}{% comment %}vinculo-exit-filter:end{% endcomment %}\n  <head>",
);

function storeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "s1",
    connection_id: CONN,
    side: "vitrine",
    shop_domain: "vitrine.myshopify.com",
    scopes: "read_products,read_themes,write_themes",
    status: "connected",
    access_token_encrypted: "enc",
    token_expires_at: null,
    auth_mode: "credentials",
    client_id: "cid",
    client_secret_encrypted: "cenc",
    script_theme_id: THEME_ID,
    script_theme_name: "Dawn",
    script_installed_at: "2026-10-01T12:05:00.000Z",
    ...overrides,
  };
}

type ThemeFiles = {
  layout: string | null;
  snippet: string | null;
  exitFilter: string | null;
};

type GqlCall = { query: string; variables: Record<string, unknown> };

// Fila de respostas do GraphQL: 1ª = query do tema, depois upsert/delete.
function mockGraphQl(theme: ThemeFiles) {
  const calls: GqlCall[] = [];
  syncMock.graphQl.mockImplementation(
    async (_shop: string, _token: string, query: string, variables: Record<string, unknown>) => {
      calls.push({ query, variables });
      if (query.includes("themes(")) {
        const nodes: { filename: string; body: { content?: string } | null }[] = [];
        if (theme.layout !== null) {
          nodes.push({ filename: LAYOUT_FILENAME, body: { content: theme.layout } });
        }
        if (theme.snippet !== null) {
          nodes.push({ filename: MAIN_SNIPPET_FILENAME, body: { content: theme.snippet } });
        }
        if (theme.exitFilter !== null) {
          nodes.push({
            filename: EXIT_FILTER_SNIPPET_FILENAME,
            body: { content: theme.exitFilter },
          });
        }
        return { themes: { nodes: [{ id: THEME_ID, name: "Dawn", files: { nodes } }] } };
      }
      if (query.includes("themeFilesUpsert")) {
        return { themeFilesUpsert: { upsertedThemeFiles: [], userErrors: [] } };
      }
      if (query.includes("themeFilesDelete")) {
        return { themeFilesDelete: { deletedThemeFiles: [], userErrors: [] } };
      }
      throw new Error(`GraphQL inesperado: ${query}`);
    },
  );
  return calls;
}

function upsertedFiles(calls: GqlCall[]) {
  const upsert = calls.find((c) => c.query.includes("themeFilesUpsert"));
  if (!upsert) return [] as { filename: string; value: string }[];
  const files = upsert.variables["files"] as { body: { value: string }; filename: string }[];
  return files.map((f) => ({ filename: f.filename, value: f.body.value }));
}

function deletedFiles(calls: GqlCall[]) {
  const del = calls.find((c) => c.query.includes("themeFilesDelete"));
  if (!del) return [] as string[];
  return del.variables["files"] as string[];
}

// Cliente Supabase mínimo: só a tabela `connections` (checkout_domain) e o
// storage (URL pública do mapeamento) são usados por syncExitFilterSnippet.
function mockDb(checkoutDomain: string) {
  const selectChain = {
    select: () => selectChain,
    eq: () => selectChain,
    single: async () => ({ data: { checkout_domain: checkoutDomain }, error: null }),
  };
  return {
    from: () => selectChain,
    storage: {
      from: () => ({
        getPublicUrl: () => ({ data: { publicUrl: "https://cdn.test/map.json" } }),
      }),
    },
  } as never;
}

beforeEach(() => {
  syncMock.loadConnectedStore.mockReset();
  syncMock.ensureFreshToken.mockReset();
  syncMock.graphQl.mockReset();
  syncMock.patchStoreQuietly.mockReset();
  syncMock.loadConnectedStore.mockResolvedValue(storeRow());
  syncMock.ensureFreshToken.mockResolvedValue("shpat_x");
  syncMock.patchStoreQuietly.mockResolvedValue(undefined);
});

describe("syncExitFilterSnippet", () => {
  it("ativado: grava o snippet do filtro e injeta o render antes do <head>", async () => {
    const calls = mockGraphQl({ layout: LAYOUT, snippet: MAIN_SNIPPET, exitFilter: null });

    const result = await syncExitFilterSnippet(mockDb("checkout.loja.com.br"), CONN, {
      enabled: true,
    });

    expect(result.exitFilterInstalled).toBe(true);
    expect(result.layoutChanged).toBe(true);

    const files = upsertedFiles(calls);
    const snippet = files.find((f) => f.filename === EXIT_FILTER_SNIPPET_FILENAME);
    expect(snippet).toBeDefined();
    // O host vem do checkout_domain da conexão.
    expect(snippet!.value).toContain("checkout.loja.com.br");

    const layout = files.find((f) => f.filename === LAYOUT_FILENAME);
    expect(layout).toBeDefined();
    // O render do filtro precisa vir ANTES do <head> (ordem do interceptor).
    expect(layout!.value.indexOf("vinculo-exit-filter")).toBeLessThan(
      layout!.value.indexOf("<head>"),
    );
  });

  it("ativado: não toca no snippet principal de redirecionamento", async () => {
    const calls = mockGraphQl({ layout: LAYOUT, snippet: MAIN_SNIPPET, exitFilter: null });

    await syncExitFilterSnippet(mockDb("checkout.loja.com.br"), CONN, { enabled: true });

    const files = upsertedFiles(calls);
    expect(files.some((f) => f.filename === MAIN_SNIPPET_FILENAME)).toBe(false);
    expect(deletedFiles(calls)).toEqual([]);
  });

  it("desativado: remove o snippet e o render do filtro, preservando o principal", async () => {
    const calls = mockGraphQl({
      layout: LAYOUT_WITH_FILTER,
      snippet: MAIN_SNIPPET,
      exitFilter: buildExitFilterSnippet(["checkout.loja.com.br"]),
    });

    const result = await syncExitFilterSnippet(mockDb("checkout.loja.com.br"), CONN, {
      enabled: false,
    });

    expect(result.exitFilterInstalled).toBe(false);
    expect(result.layoutChanged).toBe(true);
    // Só o snippet do filtro é removido; o principal fica no tema.
    expect(deletedFiles(calls)).toEqual([EXIT_FILTER_SNIPPET_FILENAME]);
    const layout = upsertedFiles(calls).find((f) => f.filename === LAYOUT_FILENAME);
    expect(layout!.value).not.toContain("vinculo-exit-filter");
    expect(layout!.value).not.toContain(MAIN_SNIPPET_FILENAME);
  });

  it("desativado quando o filtro não existe: não apaga nada", async () => {
    const calls = mockGraphQl({ layout: LAYOUT, snippet: MAIN_SNIPPET, exitFilter: null });

    const result = await syncExitFilterSnippet(mockDb("checkout.loja.com.br"), CONN, {
      enabled: false,
    });

    expect(result.exitFilterInstalled).toBe(false);
    expect(result.layoutChanged).toBe(false);
    expect(upsertedFiles(calls)).toEqual([]);
    expect(deletedFiles(calls)).toEqual([]);
  });

  it("idempotente: reexecutar com o filtro já correto não grava nada", async () => {
    const calls = mockGraphQl({
      layout: LAYOUT_WITH_FILTER,
      snippet: MAIN_SNIPPET,
      exitFilter: buildExitFilterSnippet(["checkout.loja.com.br"]),
    });

    const result = await syncExitFilterSnippet(mockDb("checkout.loja.com.br"), CONN, {
      enabled: true,
    });

    expect(result.exitFilterInstalled).toBe(true);
    expect(result.layoutChanged).toBe(false);
    expect(upsertedFiles(calls)).toEqual([]);
    expect(deletedFiles(calls)).toEqual([]);
  });

  it("troca de domínio: reescreve o snippet com o novo host do checkout_domain", async () => {
    const calls = mockGraphQl({
      layout: LAYOUT_WITH_FILTER,
      snippet: MAIN_SNIPPET,
      exitFilter: buildExitFilterSnippet(["checkout.antigo.com.br"]),
    });

    await syncExitFilterSnippet(mockDb("checkout.novo.com.br"), CONN, { enabled: true });

    const snippet = upsertedFiles(calls).find((f) => f.filename === EXIT_FILTER_SNIPPET_FILENAME);
    expect(snippet).toBeDefined();
    expect(snippet!.value).toContain("checkout.novo.com.br");
    expect(snippet!.value).not.toContain("checkout.antigo.com.br");
  });

  it("checkout_domain inválido: recusa com erro e não remove o filtro do tema", async () => {
    const calls = mockGraphQl({
      layout: LAYOUT_WITH_FILTER,
      snippet: MAIN_SNIPPET,
      exitFilter: buildExitFilterSnippet(["checkout.loja.com.br"]),
    });

    // Host de plataforma é recusado. O erro NÃO pode virar "desligar": o filtro
    // que já estava no tema precisa continuar lá.
    await expect(
      syncExitFilterSnippet(mockDb("minhaloja.myshopify.com"), CONN, { enabled: true }),
    ).rejects.toThrow(/plataforma Shopify/);
    expect(upsertedFiles(calls)).toEqual([]);
    expect(deletedFiles(calls)).toEqual([]);
  });

  it("layout sem <html>: recusa sem gravar nada", async () => {
    const calls = mockGraphQl({
      layout: "<head><title>Loja</title></head><body>x</body>",
      snippet: MAIN_SNIPPET,
      exitFilter: null,
    });

    await expect(
      syncExitFilterSnippet(mockDb("checkout.loja.com.br"), CONN, { enabled: true }),
    ).rejects.toThrow(/<html>/);
    expect(upsertedFiles(calls)).toEqual([]);
  });

  it("tema sem layout: recusa com mensagem clara", async () => {
    mockGraphQl({ layout: null, snippet: MAIN_SNIPPET, exitFilter: null });

    await expect(
      syncExitFilterSnippet(mockDb("checkout.loja.com.br"), CONN, { enabled: true }),
    ).rejects.toThrow(/layout\/theme\.liquid/);
  });
});
