-- Filtro de saída (exit filter) por conexão: quando true, o Hiddenfy instala
-- o snippet `vinculo-exit-filter` no tema publicado da vitrine, logo após a tag
-- <html> (antes do interceptor `shopify.exit_interstitial` da Shopify), para
-- autorizar apenas o host de checkout desta conexão no aviso de saída.
--
-- A coluna guarda a PREFERÊNCIA do lojista (o que ele ligou no painel); o
-- estado real no tema é lido da Shopify (getRedirectScriptStatus).
--
-- Idempotente: pode rodar em bases já migradas sem erro.
ALTER TABLE public.connections
  ADD COLUMN IF NOT EXISTS exit_filter boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.connections.exit_filter IS
  'Preferência do lojista: instalar o snippet de filtro de saída (vinculo-exit-filter) no tema da vitrine.';
