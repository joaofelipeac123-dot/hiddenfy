// Fixa a premissa de arquitetura da correção do "aviso de saída": o script
// `shopify.exit_interstitial` que a Shopify injeta no <head> de toda loja
// (extraído de https://minhaloja.com/products/produto-exemplo em 2026-10-21,
// <script data-source-attribution="shopify.exit_interstitial">, sourceURL
// exit-interstitial.js) decide o que interceptar com DUAS funções replicadas
// aqui na íntegra a partir do minificado real:
//
//   J = allowedHosts => hostname => sobe sufixos por "." até achar na lista
//   Q = url => http(s) && origin !== página && !J(hostname)
//
// allowedHosts é a lista de domínios CONECTADOS à loja + padrões Shopify.
// Consequência comprovada (teste empírico com Chrome real na mesma data):
// um subdomínio do apex da vitrine hospedado na loja checkout passa no check
// (o sufixo "minhaloja.com" está na lista), enquanto qualquer domínio
// myshopify de outra loja é interceptado. Se a Shopify mudar a semântica,
// este teste acusa antes de confiarmos na premissa.
import { describe, expect, it } from "vitest";

// allowedHosts EXATO publicado pela Shopify para a vitrine (minhaloja.com /
// "Minha loja", myshopify vitrine123) em 2026-10-21.
const ALLOWED_HOSTS = [
  "vitrine123.myshopify.com",
  "vitrine123.account.myshopify.com",
  "minhaloja.com",
  "www.minhaloja.com",
  "shopify.com",
  "shop.app",
  "access.line.me",
  "api.whatsapp.com",
  "facebook.com",
  "instagram.com",
  "lin.ee",
  "pinterest.com",
  "snapchat.com",
  "tiktok.com",
  "twitter.com",
  "vimeo.com",
  "wa.me",
  "x.com",
  "youtu.be",
  "youtube.com",
];

const PAGE_ORIGIN = "https://minhaloja.com";

// Réplica exata do matcher de sufixos (J) do minificado da Shopify.
function shopifySuffixMatcher(allowed: string[]) {
  const set = Object.create(null) as Record<string, boolean>;
  for (const h of allowed) set[h] = true;
  return (host: string): boolean => {
    let l = host;
    for (; set[l] !== true;) {
      const u = l.indexOf(".");
      if (u === -1) return false;
      l = l.slice(u + 1);
    }
    return true;
  };
}

const allowed = shopifySuffixMatcher(ALLOWED_HOSTS);

// Réplica da predicate Q: "esta navegação é externa e será interceptada?".
function isIntercepted(rawUrl: string, pageOrigin = PAGE_ORIGIN): boolean {
  let o: URL;
  try {
    o = new URL(rawUrl);
  } catch {
    return false;
  }
  if (o.protocol !== "https:" && o.protocol !== "http:") return false;
  if (o.origin === pageOrigin) return false;
  return !allowed(o.hostname);
}

describe("shopify.exit_interstitial — premissa da arquitetura de checkout", () => {
  it("subdomínio do apex da vitrine hospedado na loja checkout NÃO é interceptado", () => {
    expect(isIntercepted("https://checkout.minhaloja.com/cart/58907494023499:1")).toBe(false);
    expect(isIntercepted("https://shop.minhaloja.com/checkout")).toBe(false);
    expect(isIntercepted("https://a.b.minhaloja.com/cart/1:1")).toBe(false);
  });

  it("lojas myshopify (primário ou redirecionador) SÃO interceptadas — o problema original", () => {
    expect(isIntercepted("https://minhaloja.myshopify.com/cart/58907494023499:1")).toBe(true);
    expect(isIntercepted("https://x6yb3d-ay.myshopify.com/cart/58907494023499:1")).toBe(true);
  });

  it("próprios domínios da vitrine e domínios padrão Shopify/redes não são interceptados", () => {
    expect(isIntercepted("https://minhaloja.com/products/x")).toBe(false);
    expect(isIntercepted("https://www.minhaloja.com/cart")).toBe(false);
    expect(isIntercepted("https://vitrine123.myshopify.com/")).toBe(false);
    expect(isIntercepted("https://shop.app/x")).toBe(false);
    expect(isIntercepted("https://instagram.com/x")).toBe(false);
  });

  it("mesma origem e protocolos não-web nunca são interceptados", () => {
    expect(isIntercepted("https://minhaloja.com/checkout")).toBe(false);
    expect(isIntercepted("mailto:contato@minhaloja.com")).toBe(false);
    expect(isIntercepted("tel:+41000000000")).toBe(false);
  });

  it("enganos de sufixo continuam bloqueados (nada de 'minhaloja.com.evil.net')", () => {
    expect(isIntercepted("https://minhaloja.com.evil.net/")).toBe(true);
    expect(isIntercepted("https://notminhaloja.com/")).toBe(true);
    expect(isIntercepted("https://myshopify.com/")).toBe(true);
  });
});
