-- Fase 7: multiusuário + papel de administrador.
--  - profiles: um por usuário do Auth (trigger), com role 'admin' | 'user'.
--  - connections.owner_id: dono da conexão (default auth.uid()).
--  - RLS por dono em connections/variants/matches; admin enxerga tudo.
--  - O usuário mais antigo do Auth vira admin e herda as conexões existentes.

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- SECURITY DEFINER para não recursar na policy de profiles.
CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin');
$$;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

CREATE POLICY "profiles read self or admin" ON public.profiles
  FOR SELECT TO authenticated USING (id = auth.uid() OR public.is_admin());
-- Escrita em profiles apenas via service_role (server functions do admin).

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email) VALUES (NEW.id, NEW.email)
  ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;
  RETURN NEW;
END $$;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT OR UPDATE OF email ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Backfill: usuários já existentes; o mais antigo passa a ser admin.
INSERT INTO public.profiles (id, email)
  SELECT id, email FROM auth.users ON CONFLICT (id) DO NOTHING;
UPDATE public.profiles SET role = 'admin'
  WHERE id = (SELECT id FROM auth.users ORDER BY created_at ASC LIMIT 1);

-- Dono da conexão.
ALTER TABLE public.connections
  ADD COLUMN owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
UPDATE public.connections
   SET owner_id = (SELECT id FROM public.profiles WHERE role = 'admin' ORDER BY created_at LIMIT 1)
 WHERE owner_id IS NULL;
ALTER TABLE public.connections ALTER COLUMN owner_id SET NOT NULL;
ALTER TABLE public.connections ALTER COLUMN owner_id SET DEFAULT auth.uid();
CREATE INDEX connections_owner_id ON public.connections(owner_id);

-- RLS por dono (substitui as policies USING (true) da 0000).
DROP POLICY "auth all connections" ON public.connections;
CREATE POLICY "connections owner or admin" ON public.connections
  FOR ALL TO authenticated
  USING (owner_id = auth.uid() OR public.is_admin())
  WITH CHECK (owner_id = auth.uid() OR public.is_admin());

DROP POLICY "auth all variants" ON public.variants;
CREATE POLICY "variants via connection" ON public.variants
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.connections c
                  WHERE c.id = connection_id AND (c.owner_id = auth.uid() OR public.is_admin())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.connections c
                       WHERE c.id = connection_id AND (c.owner_id = auth.uid() OR public.is_admin())));

DROP POLICY "auth all matches" ON public.matches;
CREATE POLICY "matches via connection" ON public.matches
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.connections c
                  WHERE c.id = connection_id AND (c.owner_id = auth.uid() OR public.is_admin())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.connections c
                       WHERE c.id = connection_id AND (c.owner_id = auth.uid() OR public.is_admin())));
