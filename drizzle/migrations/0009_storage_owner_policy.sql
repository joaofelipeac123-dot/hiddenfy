-- Hardening: a policy da 0002 deixava qualquer usuário autenticado gravar/apagar
-- QUALQUER objeto do bucket público "mappings" (a URL do mapa é visível no tema
-- da vitrine → um usuário poderia sobrescrever o mapeamento de outro lojista).
-- Agora só o dono da conexão (ou admin) escreve mapping_<id>.json; leitura
-- continua pública (o script da vitrine precisa ler).
DROP POLICY IF EXISTS "authenticated manage mappings" ON storage.objects;

CREATE POLICY "mappings write by connection owner" ON storage.objects
  FOR ALL TO authenticated
  USING (
    bucket_id = 'mappings'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.connections c
         WHERE c.owner_id = auth.uid()
           AND storage.objects.name = 'mapping_' || c.id::text || '.json'
      )
    )
  )
  WITH CHECK (
    bucket_id = 'mappings'
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.connections c
         WHERE c.owner_id = auth.uid()
           AND storage.objects.name = 'mapping_' || c.id::text || '.json'
      )
    )
  );
