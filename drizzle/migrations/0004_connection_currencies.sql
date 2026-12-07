-- Moedas detectadas via Shopify (shop.currencyCode) por loja, expostas em
-- `connections` para leitura client-side sem tocar na tabela de secrets
-- (shopify_stores). Sem conversão cambial: apenas detectar/armazenar/exibir.
ALTER TABLE public.connections ADD COLUMN vitrine_currency text;
ALTER TABLE public.connections ADD COLUMN checkout_currency text;
