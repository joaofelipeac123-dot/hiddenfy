-- Fase 6: conexão por credenciais do próprio lojista (app criado no Dev
-- Dashboard da Shopify, client credentials grant) e estado do script de
-- redirecionamento instalado no tema da vitrine.
-- Linhas antigas (OAuth do app único) permanecem válidas: auth_mode = 'oauth'.
-- Client Secret cifrado com a mesma chave dos tokens (SHOPIFY_ENCRYPTION_KEY).
ALTER TABLE public.shopify_stores
  ADD COLUMN auth_mode text NOT NULL DEFAULT 'oauth' CHECK (auth_mode IN ('oauth','credentials')),
  ADD COLUMN client_id text,
  ADD COLUMN client_secret_encrypted text,
  ADD COLUMN script_theme_id text,
  ADD COLUMN script_theme_name text,
  ADD COLUMN script_installed_at timestamptz;
