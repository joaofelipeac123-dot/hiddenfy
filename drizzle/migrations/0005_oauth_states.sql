-- Nonces single-use do fluxo OAuth da Shopify (parâmetro `state`, proteção CSRF).
-- Gerados e validados apenas no servidor; sem grant para `authenticated`.
CREATE TABLE public.oauth_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state text NOT NULL UNIQUE,
  connection_id uuid NOT NULL REFERENCES public.connections(id) ON DELETE CASCADE,
  side text NOT NULL CHECK (side IN ('vitrine','checkout')),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX oauth_states_expires_at ON public.oauth_states(expires_at);
GRANT ALL ON public.oauth_states TO service_role;
ALTER TABLE public.oauth_states ENABLE ROW LEVEL SECURITY;
-- Deny-all por omissão: sem policy para `authenticated`, RLS bloqueia o role.
