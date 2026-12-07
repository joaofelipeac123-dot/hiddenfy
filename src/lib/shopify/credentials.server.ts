// Server-only: conexão de uma loja com as credenciais do app do próprio
// lojista (Dev Dashboard → client credentials grant). Sem redirect/OAuth:
// o token (24h, sem refresh token) é obtido direto com Client ID + Secret e
// renovado pelo sync com as mesmas credenciais (sync.server#ensureFreshToken).
// Requisito da Shopify: app e loja na mesma organização.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

import { missingScopes, requiredScopesFor } from "./credentials";
import { decryptSecret } from "./crypto.server";
import {
  fetchShopMeta,
  normalizeShop,
  persistConnectedStore,
  refreshAfterCheckoutDomainChange,
  type ShopifySide,
} from "./oauth.server";

type DB = SupabaseClient<Database>;

export type ClientCredentialsToken = {
  access_token: string;
  scope?: string;
  expires_in?: number;
};

// Mensagens pt-BR para as recusas mais comuns do endpoint de token.
export function clientCredentialsErrorMessage(status: number, detail: string): string {
  if (/shop_not_permitted|cannot be performed on this shop/i.test(detail)) {
    return (
      "A Shopify recusou as credenciais: o app precisa pertencer à mesma organização Shopify " +
      "da loja. Crie o app no Dev Dashboard da organização dona da loja e instale-o nela."
    );
  }
  if (status === 401 || /invalid_client|invalid api key|invalid_request/i.test(detail)) {
    return "Client ID ou Client Secret inválidos. Confira os valores em Settings do app no Dev Dashboard.";
  }
  if (status === 404) return "Loja não encontrada. Confira o domínio .myshopify.com.";
  return `A Shopify não emitiu o token de acesso (HTTP ${status}${detail ? `: ${detail}` : ""}).`;
}

export async function requestClientCredentialsToken(
  shop: string,
  clientId: string,
  clientSecret: string,
): Promise<ClientCredentialsToken> {
  // Valida o domínio antes do try: erro de formato não pode virar "falha de rede".
  const domain = normalizeShop(shop);
  let response: Response;
  try {
    response = await fetch(`https://${domain}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });
  } catch {
    throw new Error("Não foi possível conectar à Shopify. Confira o domínio e tente novamente.");
  }
  if (!response.ok) {
    let detail = "";
    try {
      // Shopify: { error: "shop_not_permitted", error_description: "..." }.
      const json = (await response.json()) as Record<string, unknown>;
      detail = [json["error"], json["error_description"], json["errors"]]
        .filter((v) => v !== undefined && v !== null && v !== "")
        .map((v) => (typeof v === "string" ? v : JSON.stringify(v)))
        .join(": ");
    } catch {
      /* corpo não-JSON */
    }
    throw new Error(clientCredentialsErrorMessage(response.status, detail));
  }
  const token = (await response.json()) as Partial<ClientCredentialsToken>;
  if (!token.access_token) throw new Error("Resposta da Shopify sem access_token.");
  return token as ClientCredentialsToken;
}

export type ConnectWithCredentialsResult = {
  shopDomain: string;
  currency: string | null;
  scopes: string | null;
};

// Troca credenciais por token, valida escopos do lado, lê moeda/domínio e
// persiste (token e secret cifrados). Em escopo/meta inválidos grava a linha
// com status 'error' (visível no painel) e lança o motivo em pt-BR.
export async function connectWithCredentials(params: {
  connectionId: string;
  side: ShopifySide;
  shop: string;
  clientId: string;
  clientSecret: string;
}): Promise<ConnectWithCredentialsResult> {
  const shop = normalizeShop(params.shop);
  const token = await requestClientCredentialsToken(shop, params.clientId, params.clientSecret);

  const missing = missingScopes(token.scope, requiredScopesFor(params.side));

  let currency: string | null = null;
  let shopDomain = shop;
  let metaError = false;
  try {
    const meta = await fetchShopMeta(shop, token.access_token);
    currency = meta.currencyCode;
    shopDomain = meta.myshopifyDomain.toLowerCase();
  } catch (error) {
    console.error("[shopify-credentials] shop meta failed:", error);
    metaError = true;
  }

  let status: "connected" | "error" = "connected";
  let lastError: string | null = null;
  if (missing.length > 0) {
    status = "error";
    lastError =
      `Escopos não concedidos: ${missing.join(", ")}. Adicione-os na versão do app no ` +
      "Dev Dashboard, reinstale o app na loja e salve novamente.";
  } else if (metaError) {
    status = "error";
    lastError = "Falha ao consultar shop { currencyCode myshopifyDomain }.";
  }

  const { domainChanged } = await persistConnectedStore({
    connectionId: params.connectionId,
    side: params.side,
    shopDomain,
    accessToken: token.access_token,
    expiresInSeconds: token.expires_in,
    grantedScopes: token.scope,
    currency,
    status,
    lastError,
    authMode: "credentials",
    clientId: params.clientId,
    clientSecret: params.clientSecret,
  });

  if (status !== "connected") throw new Error(lastError ?? "Não foi possível conectar a loja.");
  if (domainChanged && params.side === "checkout") {
    await refreshAfterCheckoutDomainChange(params.connectionId);
  }
  return { shopDomain, currency, scopes: token.scope ?? null };
}

// Secret já salvo (cifrado) para "Reconectar" sem pedir o valor de novo.
export async function loadStoredClientSecret(
  admin: DB,
  connectionId: string,
  side: ShopifySide,
): Promise<{ clientId: string; clientSecret: string } | null> {
  const { data, error } = await admin
    .from("shopify_stores")
    .select("auth_mode, client_id, client_secret_encrypted")
    .eq("connection_id", connectionId)
    .eq("side", side)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || data.auth_mode !== "credentials" || !data.client_id || !data.client_secret_encrypted)
    return null;
  return { clientId: data.client_id, clientSecret: decryptSecret(data.client_secret_encrypted) };
}
