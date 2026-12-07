-- Fase 7b: códigos de acesso para cadastro (gerados pelo admin, uso único,
-- com validade). Acesso exclusivo via service_role nas server functions;
-- nenhuma policy para `authenticated` (deny-all).
CREATE TABLE public.signup_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  note text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  used_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX signup_codes_expires_at ON public.signup_codes(expires_at);
GRANT ALL ON public.signup_codes TO service_role;
ALTER TABLE public.signup_codes ENABLE ROW LEVEL SECURITY;
