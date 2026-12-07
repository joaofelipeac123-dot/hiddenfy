-- Credenciais e metadados da instalação Shopify por loja (Opção A: app único,
-- Client ID/Secret globais em env do servidor — ficam FORA do banco).
-- SECURITY: access tokens cifrados com AES-256-GCM (SHOPIFY_ENCRYPTION_KEY).
-- NENHUM grant para `authenticated` e nenhuma policy RLS para esse role:
-- acesso exclusivo via service_role em código server-side (client.server.ts).
CREATE TABLE public.shopify_stores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.connections(id) ON DELETE CASCADE,
  side text NOT NULL CHECK (side IN ('vitrine','checkout')),
  shop_domain text NOT NULL,
  access_token_encrypted text NOT NULL,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  scopes text,
  currency text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','connected','reauthorize','error')),
  last_error text,
  connected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, side)
);
CREATE INDEX shopify_stores_shop_domain ON public.shopify_stores(shop_domain);
GRANT ALL ON public.shopify_stores TO service_role;
ALTER TABLE public.shopify_stores ENABLE ROW LEVEL SECURITY;
-- Deny-all por omissão: sem policy para `authenticated`, RLS bloqueia o role.
