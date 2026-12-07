// Server-only Shopify OAuth (authorization code grant) — Opção A: app único,
// credenciais globais em env (SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET / APP_URL).
// Escopo único aprovado: read_products (validado com o usuário na Fase 2).
// O algoritmo de validação de HMAC espelha a lib oficial shopify-api-js:
// remove hmac/signature, ordena as chaves, serializa via URLSearchParams,
// HMAC-SHA256 hex com o client_secret e comparação em tempo constante.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";

import { connectionDomainAfterConnect } from "../domains";

import { encryptSecret } from "./crypto.server";

type DB = SupabaseClient<Database>;
export type ShopifySide = "vitrine" | "checkout";

export const REQUIRED_SCOPES = ["read_products"] as const;
const STATE_TTL_MS = 10 * 60 * 1000;
const HMAC_TIMESTAMP_TOLERANCE_SEC = 90;
const DEFAULT_API_VERSION = "2026-10";

export type ShopifyTokenResponse = {
  access_token: string;
  scope?: string;
  expires_in?: number;
  refresh_token?: string;
};

export type ShopMeta = { currencyCode: string; myshopifyDomain: string };

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

function apiVersion(): string {
  return process.env["SHOPIFY_API_VERSION"] || DEFAULT_API_VERSION;
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// "https://Loja.MyShopify.com/qualquer" → "loja.myshopify.com"; lança se inválido.
export function normalizeShop(input: string): string {
  const shop = input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  if (
    !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.myshopify\.com$/.test(shop)
  ) {
    throw new Error("Domínio de loja Shopify inválido (esperado: loja.myshopify.com).");
  }
  return shop;
}

export function buildAuthorizeUrl(shop: string, state: string): string {
  const clientId = requireEnv("SHOPIFY_CLIENT_ID");
  const appUrl = requireEnv("APP_URL").replace(/\/+$/, "");
  const params = new URLSearchParams({
    client_id: clientId,
    scope: REQUIRED_SCOPES.join(","),
    redirect_uri: `${appUrl}/api/shopify/oauth/callback`,
    state,
  });
  return `https://${normalizeShop(shop)}/admin/oauth/authorize?${params.toString()}`;
}

// Retorna false quando o HMAC não confere ou o timestamp está fora da janela
// de 90s (mesma tolerância da lib oficial).
export function validateCallbackHmac(
  params: Record<string, string>,
  clientSecret: string,
  nowMs: number = Date.now(),
): boolean {
  const receivedHmac = params["hmac"];
  if (!receivedHmac) return false;

  const entries = Object.entries(params)
    .filter(([key]) => key !== "hmac" && key !== "signature")
    .sort(([a], [b]) => a.localeCompare(b));
  const message = new URLSearchParams();
  for (const [key, value] of entries) message.append(key, value);

  const localHmac = createHmac("sha256", clientSecret).update(message.toString()).digest("hex");
  if (!constantTimeEquals(localHmac, receivedHmac)) return false;

  const timestamp = params["timestamp"];
  if (timestamp !== undefined) {
    const seconds = Number(timestamp);
    if (!Number.isFinite(seconds)) return false;
    if (Math.abs(Math.trunc(nowMs / 1000) - seconds) > HMAC_TIMESTAMP_TOLERANCE_SEC) return false;
  }
  return true;
}

// Escopos retornados pela Shopify ("read_products,read_orders") vs. os exigidos.
export function missingRequiredScopes(granted: string | null | undefined): string[] {
  const grantedSet = new Set(
    (granted ?? "")
      .split(",")
      .map((scope) => scope.trim())
      .filter(Boolean),
  );
  return REQUIRED_SCOPES.filter((scope) => !grantedSet.has(scope));
}

// Troca o authorization code por um access token offline (expiring=1 →
// retorna refresh_token/expires_in que passamos a suportar).
export async function exchangeAuthorizationCode(
  shop: string,
  code: string,
): Promise<ShopifyTokenResponse> {
  const clientId = requireEnv("SHOPIFY_CLIENT_ID");
  const clientSecret = requireEnv("SHOPIFY_CLIENT_SECRET");
  const response = await fetch(`https://${normalizeShop(shop)}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      expiring: "1",
    }),
  });
  if (!response.ok)
    throw new Error(`Troca de authorization code falhou (HTTP ${response.status}).`);
  return (await response.json()) as ShopifyTokenResponse;
}

export async function refreshAccessToken(
  shop: string,
  refreshToken: string,
): Promise<ShopifyTokenResponse> {
  const clientId = requireEnv("SHOPIFY_CLIENT_ID");
  const clientSecret = requireEnv("SHOPIFY_CLIENT_SECRET");
  const response = await fetch(`https://${normalizeShop(shop)}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    }),
  });
  if (!response.ok) throw new Error(`Refresh do access token falhou (HTTP ${response.status}).`);
  return (await response.json()) as ShopifyTokenResponse;
}

// Identificação automática da loja + moeda (requisito da Fase 2).
export async function fetchShopMeta(shop: string, accessToken: string): Promise<ShopMeta> {
  const response = await fetch(
    `https://${normalizeShop(shop)}/admin/api/${apiVersion()}/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": accessToken,
      },
      body: JSON.stringify({ query: "query ShopMeta { shop { currencyCode myshopifyDomain } }" }),
    },
  );
  if (!response.ok) throw new Error(`Consulta de shop meta falhou (HTTP ${response.status}).`);
  const json = (await response.json()) as { data?: { shop?: ShopMeta } };
  const meta = json.data?.shop;
  if (!meta?.currencyCode || !meta?.myshopifyDomain) {
    throw new Error("Resposta inesperada de shop { currencyCode myshopifyDomain }.");
  }
  return meta;
}

// Persiste a instalação em shopify_stores (tokens cifrados com a chave da Fase 0)
// e espelha a moeda em connections (leitura client-side sem tocar nos secrets).
export async function persistConnectedStore(params: {
  connectionId: string;
  side: ShopifySide;
  shopDomain: string;
  accessToken: string;
  refreshToken?: string | undefined;
  expiresInSeconds?: number | undefined;
  grantedScopes: string | null | undefined;
  currency: string | null;
  status: "connected" | "error";
  lastError?: string | null;
  // Fase 6: modo por credenciais do lojista (default 'oauth' preserva o fluxo original).
  authMode?: "oauth" | "credentials";
  clientId?: string | null;
  clientSecret?: string | null;
}): Promise<{ domainChanged: boolean }> {
  // Loja anteriormente conectada neste lado (antes do upsert sobrescrever).
  const { data: previous, error: prevError } = await supabaseAdmin
    .from("shopify_stores")
    .select("shop_domain")
    .eq("connection_id", params.connectionId)
    .eq("side", params.side)
    .maybeSingle();
  if (prevError) throw new Error(prevError.message);

  const tokenExpiresAt = params.expiresInSeconds
    ? new Date(Date.now() + params.expiresInSeconds * 1000).toISOString()
    : null;
  const { error } = await supabaseAdmin.from("shopify_stores").upsert(
    {
      connection_id: params.connectionId,
      side: params.side,
      shop_domain: params.shopDomain,
      access_token_encrypted: encryptSecret(params.accessToken),
      refresh_token_encrypted: params.refreshToken ? encryptSecret(params.refreshToken) : null,
      token_expires_at: tokenExpiresAt,
      scopes: params.grantedScopes ?? null,
      currency: params.currency,
      status: params.status,
      last_error: params.lastError ?? null,
      connected_at: new Date().toISOString(),
      auth_mode: params.authMode ?? "oauth",
      client_id: params.authMode === "credentials" ? (params.clientId ?? null) : null,
      client_secret_encrypted:
        params.authMode === "credentials" && params.clientSecret
          ? encryptSecret(params.clientSecret)
          : null,
    },
    { onConflict: "connection_id,side" },
  );
  if (error) throw new Error(error.message);

  if (params.currency) {
    const { error: currencyError } =
      params.side === "vitrine"
        ? await supabaseAdmin
            .from("connections")
            .update({ vitrine_currency: params.currency })
            .eq("id", params.connectionId)
        : await supabaseAdmin
            .from("connections")
            .update({ checkout_currency: params.currency })
            .eq("id", params.connectionId);
    if (currencyError) throw new Error(currencyError.message);
  }

  // Loja trocada: o domínio da conexão (usado no mapping e no filtro de saída)
  // passa a ser o da loja nova. Antes ficava o da loja antiga e o
  // redirecionamento apontava para o checkout errado.
  if (params.status !== "connected") return { domainChanged: false };
  const { data: conn, error: connError } = await supabaseAdmin
    .from("connections")
    .select("vitrine_domain, checkout_domain")
    .eq("id", params.connectionId)
    .single();
  if (connError) throw new Error(connError.message);
  const nextDomain = connectionDomainAfterConnect({
    current: params.side === "vitrine" ? conn.vitrine_domain : conn.checkout_domain,
    previousShop: previous?.shop_domain ?? null,
    newShop: params.shopDomain,
  });
  if (!nextDomain) return { domainChanged: false };
  const { error: domainError } =
    params.side === "vitrine"
      ? await supabaseAdmin
          .from("connections")
          .update({ vitrine_domain: nextDomain })
          .eq("id", params.connectionId)
      : await supabaseAdmin
          .from("connections")
          .update({ checkout_domain: nextDomain })
          .eq("id", params.connectionId);
  if (domainError) throw new Error(domainError.message);
  return { domainChanged: true };
}

// Após o domínio de checkout mudar: republica o mapping (campo "domain" usado
// pelo script da vitrine) e reaplica o filtro de saída (host autorizado).
// Falhas aqui não desfazem a conexão — só são logadas.
export async function refreshAfterCheckoutDomainChange(connectionId: string): Promise<void> {
  try {
    const { runPublish } = await import("../shop.server");
    await runPublish(supabaseAdmin, connectionId);
  } catch (error) {
    console.error("[shopify] republish after domain change failed:", error);
  }
  try {
    const { data: conn } = await supabaseAdmin
      .from("connections")
      .select("exit_filter")
      .eq("id", connectionId)
      .single();
    if (conn?.exit_filter === true) {
      const { syncExitFilterSnippet } = await import("./theme-script.server");
      await syncExitFilterSnippet(supabaseAdmin, connectionId, { enabled: true });
    }
  } catch (error) {
    console.error("[shopify] exit filter resync after domain change failed:", error);
  }
}

// Orquestra o callback OAuth e devolve sempre um redirect — nunca expõe tokens,
// secrets ou connection ids em URLs de erro externas (só após consumir o state).
export async function handleShopifyCallback(request: Request): Promise<Response> {
  const redirect = (location: string): Response =>
    new Response(null, { status: 302, headers: { Location: location } });
  const fail = (connectionId: string | null, code: string): Response =>
    redirect(
      connectionId
        ? `/conexoes/${connectionId}?shopify_error=${code}`
        : `/conexoes?shopify_error=${code}`,
    );

  try {
    const url = new URL(request.url);
    const params: Record<string, string> = {};
    url.searchParams.forEach((value, key) => {
      params[key] = value;
    });

    const code = params["code"];
    const shopParam = params["shop"];
    const state = params["state"];
    if (!code || !shopParam || !state || !params["hmac"]) return fail(null, "missing_params");

    const clientSecret = requireEnv("SHOPIFY_CLIENT_SECRET");
    if (!validateCallbackHmac(params, clientSecret)) return fail(null, "invalid_hmac");

    let shop: string;
    try {
      shop = normalizeShop(shopParam);
    } catch {
      return fail(null, "invalid_shop");
    }

    const target = await consumeOAuthState(supabaseAdmin, state);
    if (!target) return fail(null, "invalid_state");

    let token: ShopifyTokenResponse;
    try {
      token = await exchangeAuthorizationCode(shop, code);
    } catch (error) {
      console.error("[shopify-oauth] exchange failed:", error);
      return fail(target.connectionId, "exchange_failed");
    }

    // Valida o scope retornado pela Shopify antes de marcar como conectada.
    const missingScopes = missingRequiredScopes(token.scope);

    let currency: string | null = null;
    let shopDomain = shop;
    let metaError = false;
    try {
      const meta = await fetchShopMeta(shop, token.access_token);
      currency = meta.currencyCode;
      shopDomain = meta.myshopifyDomain.toLowerCase();
    } catch (error) {
      console.error("[shopify-oauth] shop meta failed:", error);
      metaError = true;
    }

    let status: "connected" | "error" = "connected";
    let lastError: string | null = null;
    if (missingScopes.length > 0) {
      status = "error";
      lastError = `Escopos não concedidos: ${missingScopes.join(", ")}. Reinstale o app com os escopos corretos.`;
    } else if (metaError) {
      status = "error";
      lastError = "Falha ao consultar shop { currencyCode myshopifyDomain }.";
    }

    let domainChanged = false;
    try {
      ({ domainChanged } = await persistConnectedStore({
        connectionId: target.connectionId,
        side: target.side,
        shopDomain,
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        expiresInSeconds: token.expires_in,
        grantedScopes: token.scope,
        currency,
        status,
        lastError,
      }));
    } catch (error) {
      console.error("[shopify-oauth] persist failed:", error);
      return fail(target.connectionId, "persist_failed");
    }

    if (status !== "connected") return fail(target.connectionId, "not_connected");
    if (domainChanged && target.side === "checkout") {
      await refreshAfterCheckoutDomainChange(target.connectionId);
    }
    return redirect(`/conexoes/${target.connectionId}?connected=${target.side}`);
  } catch (error) {
    console.error("[shopify-oauth] callback failed:", error);
    return fail(null, "callback_failed");
  }
}

export async function createOAuthState(
  db: DB,
  connectionId: string,
  side: ShopifySide,
): Promise<string> {
  const state = randomBytes(32).toString("hex");
  const { error } = await db.from("oauth_states").insert({
    state,
    connection_id: connectionId,
    side,
    expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
  });
  if (error) throw new Error(error.message);
  return state;
}

// Consome o state (single-use): devolve a conexão alvo ou null se inválido,
// expirado ou já usado.
export async function consumeOAuthState(
  db: DB,
  state: string,
): Promise<{ connectionId: string; side: ShopifySide } | null> {
  const { data, error } = await db
    .from("oauth_states")
    .select("connection_id, side, expires_at, used_at")
    .eq("state", state)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.used_at || new Date(data.expires_at).getTime() <= Date.now()) return null;

  // Atômico: só quem efetivamente marcou used_at (1 linha afetada) consome o
  // state; chamadas concorrentes com o mesmo state recebem null.
  const { data: consumed, error: updateError } = await db
    .from("oauth_states")
    .update({ used_at: new Date().toISOString() })
    .eq("state", state)
    .is("used_at", null)
    .select("connection_id, side");
  if (updateError) throw new Error(updateError.message);
  if (!consumed || consumed.length !== 1) return null;
  return { connectionId: data.connection_id, side: data.side as ShopifySide };
}
