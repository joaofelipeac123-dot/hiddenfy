// Server-only: sync de produtos via Shopify Admin GraphQL (Fase 3).
// Requer loja conectada em shopify_stores (status 'connected' ou 'error', scope
// read_products). Access tokens são lidos/cifrados apenas aqui, via service
// role (import dinâmico de client.server). Qualquer falha aqui faz o chamador
// (shop.server#syncSide) cair no fallback público /products.json.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

import { persistShopifyProducts, type ShopifyProduct } from "../shop.server";
import { decryptSecret, encryptSecret } from "./crypto.server";
import { requestClientCredentialsToken } from "./credentials.server";
import { refreshAccessToken, type ShopifySide } from "./oauth.server";

type DB = SupabaseClient<Database>;
type StoreRow = Database["public"]["Tables"]["shopify_stores"]["Row"];
type StorePatch = Database["public"]["Tables"]["shopify_stores"]["Update"];

const API_VERSION = process.env["SHOPIFY_API_VERSION"] || "2026-10";
const PAGE_SIZE = 100;
// Renova ~60s antes do expiry (recomendação oficial da Shopify).
const TOKEN_REFRESH_MARGIN_MS = 60_000;

// Falha de autenticação/autorização (token inválido, revogado ou scope insuficiente).
export class ShopifyAuthError extends Error {}

async function importAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export async function loadConnectedStore(
  connectionId: string,
  side: ShopifySide,
): Promise<StoreRow | null> {
  const admin = await importAdmin();
  const { data, error } = await admin
    .from("shopify_stores")
    .select("*")
    .eq("connection_id", connectionId)
    .eq("side", side)
    .maybeSingle();
  if (error) throw new Error(`Falha ao ler credenciais Shopify: ${error.message}`);
  // 'error' é transitório (ex.: falha de rede/GraphQL): o próximo sync tenta
  // de novo. 'reauthorize'/'pending' exigem ação do usuário.
  if (!data || (data.status !== "connected" && data.status !== "error")) return null;
  return data;
}

// Atualiza status/last_error sem nunca lançar por cima do erro original.
export async function patchStoreQuietly(
  connectionId: string,
  side: ShopifySide,
  patch: StorePatch,
): Promise<void> {
  try {
    const admin = await importAdmin();
    const { error } = await admin
      .from("shopify_stores")
      .update(patch)
      .eq("connection_id", connectionId)
      .eq("side", side);
    if (error) console.warn(`[shopify-sync] falha ao atualizar status: ${error.message}`);
  } catch (error) {
    console.warn(
      `[shopify-sync] falha ao atualizar status: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

// Devolve um access token válido, renovando o token expirável se necessário.
// Lança ShopifyAuthError (após marcar 'reauthorize') quando a renovação falha.
export async function ensureFreshToken(row: StoreRow): Promise<string> {
  const token = decryptSecret(row.access_token_encrypted);
  const expiresAt = row.token_expires_at ? Date.parse(row.token_expires_at) : null;
  if (expiresAt === null || Date.now() < expiresAt - TOKEN_REFRESH_MARGIN_MS) return token;

  // Fase 6: token de client credentials (24h, sem refresh token) é reemitido
  // com o Client ID/Secret do lojista guardados cifrados na própria linha.
  if (row.auth_mode === "credentials") {
    if (!row.client_id || !row.client_secret_encrypted) {
      await patchStoreQuietly(row.connection_id, row.side as ShopifySide, {
        status: "reauthorize",
        last_error: "Credenciais do app ausentes. Reconecte a loja.",
      });
      throw new ShopifyAuthError("Credenciais do app ausentes.");
    }
    try {
      const fresh = await requestClientCredentialsToken(
        row.shop_domain,
        row.client_id,
        decryptSecret(row.client_secret_encrypted),
      );
      await patchStoreQuietly(row.connection_id, row.side as ShopifySide, {
        access_token_encrypted: encryptSecret(fresh.access_token),
        token_expires_at: fresh.expires_in
          ? new Date(Date.now() + fresh.expires_in * 1000).toISOString()
          : null,
        status: "connected",
        last_error: null,
      });
      return fresh.access_token;
    } catch (error) {
      await patchStoreQuietly(row.connection_id, row.side as ShopifySide, {
        status: "reauthorize",
        last_error:
          "Não foi possível renovar o token com o Client ID/Secret. Confira as credenciais e reconecte a loja.",
      });
      console.warn(
        `[shopify-sync] client credentials falhou para ${row.shop_domain}: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new ShopifyAuthError("Não foi possível renovar o access token (client credentials).");
    }
  }

  if (!row.refresh_token_encrypted) {
    await patchStoreQuietly(row.connection_id, row.side as ShopifySide, {
      status: "reauthorize",
      last_error: "Access token expirado sem refresh token. Reconecte a loja.",
    });
    throw new ShopifyAuthError("Access token expirado sem refresh token.");
  }

  try {
    const refreshed = await refreshAccessToken(
      row.shop_domain,
      decryptSecret(row.refresh_token_encrypted),
    );
    await patchStoreQuietly(row.connection_id, row.side as ShopifySide, {
      access_token_encrypted: encryptSecret(refreshed.access_token),
      // A Shopify rotaciona o refresh token a cada renovação.
      refresh_token_encrypted: refreshed.refresh_token
        ? encryptSecret(refreshed.refresh_token)
        : row.refresh_token_encrypted,
      token_expires_at: refreshed.expires_in
        ? new Date(Date.now() + refreshed.expires_in * 1000).toISOString()
        : null,
      status: "connected",
      last_error: null,
    });
    return refreshed.access_token;
  } catch (error) {
    await patchStoreQuietly(row.connection_id, row.side as ShopifySide, {
      status: "reauthorize",
      last_error: "Não foi possível renovar o token. Reconecte a loja.",
    });
    console.warn(
      `[shopify-sync] refresh falhou para ${row.shop_domain}: ${error instanceof Error ? error.message : String(error)}`,
    );
    throw new ShopifyAuthError("Não foi possível renovar o access token.");
  }
}

// --- Shopify Admin GraphQL -------------------------------------------------

// Admin API 2026-10: variante não tem option1/2/3 nem featuredImage —
// as opções vêm em selectedOptions (ordem = option1..3) e a imagem em media
// (featuredImage/image estão deprecados; featuredMedia/media são os atuais).
type GraphQlVariant = {
  legacyResourceId: string;
  title: string;
  sku: string | null;
  selectedOptions: { name: string; value: string }[];
  price: string;
  media: { nodes: { preview: { image: { url: string } | null } | null }[] };
};

type GraphQlVariantPage = {
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
  nodes: GraphQlVariant[];
};

type GraphQlProduct = {
  legacyResourceId: string;
  title: string;
  handle: string;
  featuredMedia: { preview: { image: { url: string } | null } | null } | null;
  variants: GraphQlVariantPage;
};

const PRODUCTS_QUERY = `
  query VinculoProducts($cursor: String) {
    products(first: ${PAGE_SIZE}, after: $cursor) {
      pageInfo { hasNextPage endCursor }
      nodes {
        legacyResourceId
        title
        handle
        featuredMedia { preview { image { url } } }
        variants(first: ${PAGE_SIZE}) {
          pageInfo { hasNextPage endCursor }
          nodes {
            legacyResourceId
            title
            sku
            selectedOptions { name value }
            price
            media(first: 1) { nodes { preview { image { url } } } }
          }
        }
      }
    }
  }
`;

const PRODUCT_VARIANTS_QUERY = `
  query VinculoProductVariants($id: ID!, $cursor: String) {
    product(id: $id) {
      variants(first: ${PAGE_SIZE}, after: $cursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          legacyResourceId
          title
          sku
          selectedOptions { name value }
          price
          media(first: 1) { nodes { preview { image { url } } } }
        }
      }
    }
  }
`;

// Uma única chamada GraphQL; erros de rede/HTTP/GraphQL viram Error seguro
// (mensagem sem token/secret) ou ShopifyAuthError para 401/403.
export async function graphQl<T>(
  shop: string,
  accessToken: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`https://${shop}/admin/api/${API_VERSION}/graphql.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": accessToken,
      },
      body: JSON.stringify({ query, variables }),
    });
  } catch {
    throw new Error(`Loja ${shop}: falha de conexão com a Shopify Admin API.`);
  }
  if (response.status === 401 || response.status === 403) {
    throw new ShopifyAuthError(`Loja ${shop}: autorização recusada (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    throw new Error(`Loja ${shop}: Shopify Admin API respondeu HTTP ${response.status}.`);
  }
  let json: { data?: T; errors?: { message: string }[] };
  try {
    json = (await response.json()) as typeof json;
  } catch {
    throw new Error(`Loja ${shop}: resposta inválida da Shopify Admin API.`);
  }
  if (json.errors && json.errors.length > 0) {
    const first = json.errors[0]?.message ?? "erro desconhecido";
    if (/access|scope|authoriz|unauthorized|forbidden/i.test(first)) {
      throw new ShopifyAuthError(`Loja ${shop}: ${first}`);
    }
    throw new Error(`Loja ${shop}: erro no GraphQL (${first}).`);
  }
  if (!json.data) throw new Error(`Loja ${shop}: resposta GraphQL sem data.`);
  return json.data;
}

// Converte o shape GraphQL para o shape REST já usado pelo modelo atual
// (ShopifyProduct/ShopifyVariant), preservando upsert/limpeza/auto-match.
function toRestProduct(product: GraphQlProduct, variants: GraphQlVariant[]): ShopifyProduct {
  return {
    id: Number(product.legacyResourceId),
    title: product.title,
    handle: product.handle,
    images: product.featuredMedia?.preview?.image
      ? [{ src: product.featuredMedia.preview.image.url }]
      : [],
    variants: variants.map((v) => ({
      id: Number(v.legacyResourceId),
      title: v.title,
      option1: v.selectedOptions[0]?.value ?? null,
      option2: v.selectedOptions[1]?.value ?? null,
      option3: v.selectedOptions[2]?.value ?? null,
      sku: v.sku,
      price: v.price,
      featured_image: v.media.nodes[0]?.preview?.image
        ? { src: v.media.nodes[0].preview.image.url }
        : null,
    })),
  };
}

// Baixa todos os produtos com paginação por cursor (100/página) e, para
// produtos com mais de 100 variantes, pagina as variantes separadamente.
async function fetchAllGraphQlProducts(
  shop: string,
  accessToken: string,
): Promise<ShopifyProduct[]> {
  const products: ShopifyProduct[] = [];
  let cursor: string | null = null;
  type ProductsPage = {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: GraphQlProduct[];
  };
  for (;;) {
    const data: { products: ProductsPage } = await graphQl<{ products: ProductsPage }>(
      shop,
      accessToken,
      PRODUCTS_QUERY,
      { cursor },
    );
    for (const node of data.products.nodes) {
      let variants = node.variants.nodes;
      if (node.variants.pageInfo.hasNextPage) {
        variants = [...variants];
        let variantCursor = node.variants.pageInfo.endCursor;
        while (variantCursor) {
          const more = await graphQl<{
            product: { variants: GraphQlVariantPage } | null;
          }>(shop, accessToken, PRODUCT_VARIANTS_QUERY, {
            id: `gid://shopify/Product/${node.legacyResourceId}`,
            cursor: variantCursor,
          });
          if (!more.product) break;
          variants.push(...more.product.variants.nodes);
          variantCursor = more.product.variants.pageInfo.hasNextPage
            ? more.product.variants.pageInfo.endCursor
            : null;
        }
      }
      products.push(toRestProduct(node, variants));
    }
    if (!data.products.pageInfo.hasNextPage) break;
    cursor = data.products.pageInfo.endCursor;
    if (!cursor) break;
  }
  return products;
}

// Ponto de entrada do sync via Shopify. Devolve:
//  - número de variantes persistidas quando o caminho GraphQL funcionou;
//  - null quando a conexão não é Shopify/está inválida ou houve falha —
//    nesse caso o chamador usa o fallback público /products.json (inalterado).
// Erros nunca contêm tokens/secrets; falhas de auth marcam 'reauthorize'.
export async function syncSideViaShopify(
  db: DB,
  connectionId: string,
  side: ShopifySide,
): Promise<number | null> {
  let row: StoreRow | null;
  try {
    row = await loadConnectedStore(connectionId, side);
  } catch (error) {
    console.warn(
      `[shopify-sync] não foi possível ler a conexão: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
  if (!row) return null;

  try {
    const accessToken = await ensureFreshToken(row);
    const products = await fetchAllGraphQlProducts(row.shop_domain, accessToken);
    const count = await persistShopifyProducts(db, connectionId, side, products);
    await patchStoreQuietly(connectionId, side, { status: "connected", last_error: null });
    return count;
  } catch (error) {
    if (error instanceof ShopifyAuthError) {
      await patchStoreQuietly(connectionId, side, {
        status: "reauthorize",
        last_error: "Autorização inválida ou expirada. Reconecte a loja.",
      });
      console.warn(`[shopify-sync] auth falhou (${side}): ${error.message}`);
    } else {
      await patchStoreQuietly(connectionId, side, {
        status: "error",
        last_error: error instanceof Error ? error.message : "Falha desconhecida no sync Shopify.",
      });
      console.warn(
        `[shopify-sync] sync GraphQL falhou (${side}): ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return null;
  }
}
