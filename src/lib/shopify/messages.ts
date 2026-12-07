// Client-safe: textos pt-BR da UI de conexão Shopify (Fase 5). Sem imports
// server-only — os códigos espelham os redirects de oauth.server#handleShopifyCallback.

export type ShopifySide = "vitrine" | "checkout";

export const SHOPIFY_SIDES: readonly ShopifySide[] = ["vitrine", "checkout"];

export const SIDE_LABEL: Record<ShopifySide, string> = {
  vitrine: "Vitrine",
  checkout: "Checkout",
};

const ERROR_MESSAGES: Record<string, string> = {
  missing_params: "A Shopify retornou sem os parâmetros esperados. Tente conectar novamente.",
  invalid_hmac: "Assinatura (HMAC) da Shopify inválida ou expirada. Tente conectar novamente.",
  invalid_shop: "Domínio de loja Shopify inválido no retorno da autorização.",
  invalid_state:
    "Pedido de autorização inválido, expirado ou já utilizado. Inicie a conexão novamente.",
  exchange_failed: "Não foi possível obter o token de acesso junto à Shopify. Tente novamente.",
  persist_failed: "A loja autorizou o acesso, mas não foi possível salvar a conexão.",
  not_connected:
    "A loja foi autorizada, mas a conexão ficou com erro (escopo read_products ausente ou falha ao consultar a loja). Veja os detalhes abaixo.",
  callback_failed: "Erro inesperado ao concluir a conexão com a Shopify.",
};

export function shopifyErrorMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? "Não foi possível conectar a loja Shopify.";
}

export function shopifyConnectedMessage(side: ShopifySide): string {
  return `Loja ${SIDE_LABEL[side]} conectada à Shopify.`;
}

export type StatusTone = "success" | "warning" | "destructive" | "muted";

// Status de shopify_stores ('pending' | 'connected' | 'reauthorize' | 'error')
// ou null quando o lado não tem loja conectada.
export function shopifyStatusInfo(status: string | null | undefined): {
  label: string;
  tone: StatusTone;
} {
  switch (status) {
    case "connected":
      return { label: "Conectada", tone: "success" };
    case "reauthorize":
      return { label: "Reautorizar", tone: "warning" };
    case "error":
      return { label: "Erro", tone: "destructive" };
    case "pending":
      return { label: "Pendente", tone: "warning" };
    default:
      return { label: "Não conectada", tone: "muted" };
  }
}

// O sync só usa o Admin GraphQL com status 'connected'; caso contrário cai no
// fallback público (shop.server#syncSide).
export function syncModeLabel(status: string | null | undefined): string {
  return status === "connected"
    ? "Sync via Shopify Admin API"
    : "Sync via /products.json (modo público)";
}

// Erros de startShopifyConnect: env ausente vira mensagem legível; demais já
// chegam em pt-BR (ex.: normalizeShop).
export function connectErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("Missing environment variable")) {
    return "Integração Shopify não configurada no servidor (SHOPIFY_CLIENT_ID / APP_URL ausentes).";
  }
  return message || "Não foi possível iniciar a conexão com a Shopify.";
}

export function formatScopes(scopes: string | null | undefined): string {
  const list = (scopes ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list.join(", ") : "—";
}
