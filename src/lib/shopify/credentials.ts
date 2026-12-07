// Client-safe: regras do modo "credenciais do lojista" (app criado por ele no
// Dev Dashboard da Shopify). Sem imports server-only — usado no modal e nos
// módulos *.server.ts.
import type { ShopifySide } from "./messages";

export const DEV_DASHBOARD_URL = "https://dev.shopify.com/dashboard";
export const SUGGESTED_APP_NAME = "Hiddenfy";

// Vitrine: catálogo + leitura/escrita do tema (instalar o script de
// redirecionamento). Checkout: só catálogo.
export const REQUIRED_SCOPES_BY_SIDE: Record<ShopifySide, readonly string[]> = {
  vitrine: ["read_products", "read_themes", "write_themes"],
  checkout: ["read_products"],
};

export const THEME_SCOPES: readonly string[] = ["read_themes", "write_themes"];

export function requiredScopesFor(side: ShopifySide): readonly string[] {
  return REQUIRED_SCOPES_BY_SIDE[side];
}

// "read_products,write_themes" (como a Shopify devolve) vs. lista exigida.
// Na Shopify, write_x inclui read_x — e a resposta do token costuma listar só
// o write. Por isso um write concedido satisfaz o read exigido.
export function missingScopes(
  granted: string | null | undefined,
  required: readonly string[],
): string[] {
  const set = new Set<string>();
  for (const raw of (granted ?? "").split(",")) {
    const scope = raw.trim();
    if (!scope) continue;
    set.add(scope);
    if (scope.startsWith("write_")) set.add(`read_${scope.slice("write_".length)}`);
  }
  return required.filter((scope) => !set.has(scope));
}

// Aceita a URL completa ou só o nome da loja:
// "https://Minha-Loja.myshopify.com/admin" → "minha-loja"; "minha-loja" → "minha-loja".
export function parseShopName(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/\.myshopify\.com$/, "");
}

export function shopDomainFromName(name: string): string {
  const clean = parseShopName(name);
  return clean ? `${clean}.myshopify.com` : "";
}
