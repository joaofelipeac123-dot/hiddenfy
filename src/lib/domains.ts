// Domínios de loja Shopify: normalização e validação compartilhadas entre o
// servidor (publicação do mapping) e o painel (edição da conexão). Módulo puro,
// sem dependência de Supabase/Vite, para uso seguro nos dois bundles.
//
// Motivo: o snippet monta `https://<checkout_domain>/cart/...`. Se o domínio
// publicado tiver esquema, barra final ou caminho, a URL de carrinho sai
// quebrada (ex.: `https://https://loja//cart/...`). Normalizamos na publicação
// e validamos com um erro claro em vez de gerar mapping inválido.
const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export function cleanDomainHost(input: string): string {
  return input
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

export function isValidShopDomain(host: string): boolean {
  return HOST_RE.test(host);
}

// Base https das URLs de carrinho: host limpo, sem barra final. Lança erro
// claro para domínio vazio ou malformado (nada de URL quebrada em produção).
export function shopUrl(domain: string | null | undefined): string {
  const host = cleanDomainHost(domain ?? "");
  if (!isValidShopDomain(host)) {
    throw new Error(
      `Domínio inválido: "${domain ?? ""}". Informe apenas o host, ex.: loja.myshopify.com.`,
    );
  }
  return `https://${host}`;
}

// Ao conectar uma loja num lado, decide se o domínio da conexão
// (vitrine_domain / checkout_domain) deve passar a ser o myshopify da loja
// recém-conectada. Sem isso, trocar a loja de checkout deixava o mapping
// apontando para o domínio da loja antiga (redirecionamento quebrado).
// - mesmo host já gravado → nada a fazer;
// - domínio atual é outro *.myshopify.com (ou vazio/inválido) → adota o novo
//   (também corrige conexões já desatualizadas ao clicar em "Reconectar");
// - domínio próprio (ex.: checkout.loja.com) só é trocado se havia OUTRA loja
//   conectada no lado; sem loja anterior pode ser alias da mesma loja, então é
//   preservado — ajuste via "Editar domínios".
export function connectionDomainAfterConnect(params: {
  current: string | null | undefined;
  previousShop: string | null | undefined;
  newShop: string;
}): string | null {
  const newShop = cleanDomainHost(params.newShop);
  if (!isValidShopDomain(newShop)) return null;
  const current = cleanDomainHost(params.current ?? "");
  if (current === newShop) return null;
  // Outro *.myshopify.com nunca é alias desta loja: está desatualizado.
  if (!isValidShopDomain(current) || current.endsWith(".myshopify.com")) return newShop;
  const previous = params.previousShop ? cleanDomainHost(params.previousShop) : "";
  return previous && previous !== newShop ? newShop : null;
}
