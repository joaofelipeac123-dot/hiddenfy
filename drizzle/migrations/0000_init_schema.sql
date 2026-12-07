CREATE TABLE public.connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  vitrine_domain text NOT NULL,
  checkout_domain text NOT NULL,
  last_sync_at timestamptz,
  last_publish_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.connections TO authenticated;
GRANT ALL ON public.connections TO service_role;
ALTER TABLE public.connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "auth all connections" ON public.connections FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE public.variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.connections(id) ON DELETE CASCADE,
  side text NOT NULL CHECK (side IN ('vitrine','checkout')),
  product_id text NOT NULL,
  product_title text,
  product_handle text,
  variant_id text NOT NULL,
  variant_title text,
  option1 text, option2 text, option3 text,
  sku text,
  price numeric,
  image_url text,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, side, variant_id)
);
CREATE INDEX variants_conn_side ON public.variants(connection_id, side);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.variants TO authenticated;
GRANT ALL ON public.variants TO service_role;
ALTER TABLE public.variants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "auth all variants" ON public.variants FOR ALL TO authenticated USING (true) WITH CHECK (true);

CREATE TABLE public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.connections(id) ON DELETE CASCADE,
  vitrine_variant_id text NOT NULL,
  checkout_variant_id text NOT NULL,
  source text NOT NULL CHECK (source IN ('auto','manual')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, vitrine_variant_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.matches TO authenticated;
GRANT ALL ON public.matches TO service_role;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
CREATE POLICY "auth all matches" ON public.matches FOR ALL TO authenticated USING (true) WITH CHECK (true);