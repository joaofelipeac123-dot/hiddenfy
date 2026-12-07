-- Spec: o JSON publicado vive no bucket público "mappings" do Supabase Storage,
-- no arquivo mapping_{connection_id}.json (leitura pública, cache 60s).
-- A coluna connections.published_mapping, usada pela implementação anterior,
-- fica fora do schema especificado e é removida.

ALTER TABLE public.connections DROP COLUMN IF EXISTS published_mapping;

-- Cria o bucket público (idempotente).
INSERT INTO storage.buckets (id, name, public)
VALUES ('mappings', 'mappings', TRUE)
ON CONFLICT (id) DO NOTHING;

-- Escrita apenas por usuários autenticados (leitura é pública via bucket public).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'authenticated manage mappings'
  ) THEN
    CREATE POLICY "authenticated manage mappings" ON storage.objects
      FOR ALL TO authenticated
      USING (bucket_id = 'mappings')
      WITH CHECK (bucket_id = 'mappings');
  END IF;
END $$;
