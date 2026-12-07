import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { runAutoMatch, runPublish, syncSide } from "./shop.server";

const idInput = z.object({ connection_id: z.string().uuid() });

// Fase 7: as funções Shopify operam com service role (shopify_stores não tem
// policy para `authenticated`). Antes de agir, confirmam pelo client do
// usuário (RLS) que ele enxerga a conexão — dono ou admin.
async function requireConnectionAccess(
  db: SupabaseClient<Database>,
  connectionId: string,
): Promise<void> {
  const { data, error } = await db
    .from("connections")
    .select("id")
    .eq("id", connectionId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Conexão não encontrada.");
}

// sync_store: baixa as duas lojas, atualiza last_sync_at e, em seguida,
// roda auto_match + publish_mapping (a spec chama publicação automática
// após auto_match).
export const syncStore = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const { data: conn, error } = await db
      .from("connections")
      .select("*")
      .eq("id", data.connection_id)
      .single();
    if (error || !conn) throw new Error("Conexão não encontrada.");
    const vitrine = await syncSide(db, conn.id, "vitrine", conn.vitrine_domain);
    const checkout = await syncSide(db, conn.id, "checkout", conn.checkout_domain);
    const { error: syncErr } = await db
      .from("connections")
      .update({ last_sync_at: new Date().toISOString() })
      .eq("id", conn.id);
    if (syncErr) throw new Error(syncErr.message);
    const match = await runAutoMatch(db, conn.id);
    const pub = await runPublish(db, conn.id);
    return { vitrine, checkout, match, pub };
  });

// auto_match
export const autoMatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    const match = await runAutoMatch(context.supabase, data.connection_id);
    const pub = await runPublish(context.supabase, data.connection_id);
    return { match, pub };
  });

// publish_mapping — devolve a URL pública do JSON no bucket "mappings".
export const publishMapping = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idInput.parse(d))
  .handler(async ({ data, context }) => runPublish(context.supabase, data.connection_id));

// Match manual grava source = manual e dispara publicação automática.
export const setManualMatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        connection_id: z.string().uuid(),
        vitrine_variant_id: z.string(),
        checkout_variant_id: z.string(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("matches")
      .upsert({ ...data, source: "manual" }, { onConflict: "connection_id,vitrine_variant_id" });
    if (error) throw new Error(error.message);
    return runPublish(context.supabase, data.connection_id);
  });

export const removeMatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ connection_id: z.string().uuid(), vitrine_variant_id: z.string() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("matches")
      .delete()
      .eq("connection_id", data.connection_id)
      .eq("vitrine_variant_id", data.vitrine_variant_id);
    if (error) throw new Error(error.message);
    return runPublish(context.supabase, data.connection_id);
  });

const connectInput = z.object({
  connection_id: z.string().uuid(),
  side: z.enum(["vitrine", "checkout"]),
  shop: z.string().min(1),
});

// Inicia o OAuth da Shopify: grava o state single-use (service role) e devolve
// a URL de authorize para o navegador redirecionar. Nunca retorna secrets.
export const startShopifyConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => connectInput.parse(d))
  .handler(async ({ data, context }) => {
    await requireConnectionAccess(context.supabase, data.connection_id);
    const { buildAuthorizeUrl, createOAuthState, normalizeShop } =
      await import("./shopify/oauth.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const shop = normalizeShop(data.shop);
    const state = await createOAuthState(supabaseAdmin, data.connection_id, data.side);
    return { url: buildAuthorizeUrl(shop, state), shop };
  });

// Status por lado — apenas metadados (domínio, moeda, escopos, status, datas).
// Tokens/secrets nunca saem daqui.
export const getShopifyStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    await requireConnectionAccess(context.supabase, data.connection_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error, data: rows } = await supabaseAdmin
      .from("shopify_stores")
      .select(
        "side, shop_domain, currency, scopes, status, last_error, connected_at, token_expires_at, auth_mode, client_id, script_theme_id, script_theme_name, script_installed_at",
      )
      .eq("connection_id", data.connection_id)
      .order("side");
    if (error) throw new Error(error.message);
    return rows;
  });

// Desconecta a loja de um lado: apaga tokens cifrados (service role) e limpa
// a moeda espelhada na conexão. Variantes/matches já gravados permanecem;
// o próximo sync volta ao fallback público /products.json.
export const disconnectShopify = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ connection_id: z.string().uuid(), side: z.enum(["vitrine", "checkout"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireConnectionAccess(context.supabase, data.connection_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("shopify_stores")
      .delete()
      .eq("connection_id", data.connection_id)
      .eq("side", data.side);
    if (error) throw new Error(error.message);
    const { error: currencyError } =
      data.side === "vitrine"
        ? await supabaseAdmin
            .from("connections")
            .update({ vitrine_currency: null })
            .eq("id", data.connection_id)
        : await supabaseAdmin
            .from("connections")
            .update({ checkout_currency: null })
            .eq("id", data.connection_id);
    if (currencyError) throw new Error(currencyError.message);
    return { disconnected: true as const, side: data.side };
  });

// --- Fase 6: credenciais do próprio lojista (Dev Dashboard) -----------------

const credentialsInput = z.object({
  connection_id: z.string().uuid(),
  side: z.enum(["vitrine", "checkout"]),
  shop: z.string().min(1),
  client_id: z.string().trim().min(1),
  // Opcional em "Reconectar": reutiliza o secret já salvo (cifrado).
  client_secret: z.string().trim().min(1).optional(),
});

export type ScriptInstallOutcome =
  { installed: true; themeName: string } | { installed: false; error: string };

// Conecta um lado com Client ID + Secret do app do lojista (client credentials,
// sem redirect). Na Vitrine, tenta instalar o script no tema em seguida; uma
// falha nessa etapa NÃO desfaz a conexão — volta em `script` para o painel.
export const saveShopifyCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => credentialsInput.parse(d))
  .handler(async ({ data, context }) => {
    await requireConnectionAccess(context.supabase, data.connection_id);
    const { connectWithCredentials, loadStoredClientSecret } =
      await import("./shopify/credentials.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let clientSecret = data.client_secret;
    if (!clientSecret) {
      const stored = await loadStoredClientSecret(supabaseAdmin, data.connection_id, data.side);
      if (!stored || stored.clientId !== data.client_id) {
        throw new Error("Informe o Client Secret para conectar esta loja.");
      }
      clientSecret = stored.clientSecret;
    }

    const result = await connectWithCredentials({
      connectionId: data.connection_id,
      side: data.side,
      shop: data.shop,
      clientId: data.client_id,
      clientSecret,
    });

    let script: ScriptInstallOutcome | null = null;
    if (data.side === "vitrine") {
      try {
        const { installRedirectScript } = await import("./shopify/theme-script.server");
        const r = await installRedirectScript(context.supabase, data.connection_id);
        script = { installed: true, themeName: r.themeName };
      } catch (e) {
        script = { installed: false, error: e instanceof Error ? e.message : String(e) };
      }
    }
    return { ...result, script };
  });

// Estado real do script no tema publicado da vitrine (lê a Shopify).
export const getVitrineScriptStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    await requireConnectionAccess(context.supabase, data.connection_id);
    const { getRedirectScriptStatus } = await import("./shopify/theme-script.server");
    return getRedirectScriptStatus(data.connection_id, context.supabase);
  });

// Instala/reinstala (idempotente; serve após troca de tema).
// exit_filter: instala também o snippet de filtro de saída opcional, com o
// host autorizado derivado do checkout_domain da conexão (ver exit-filter.ts).
export const installVitrineScript = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ connection_id: z.string().uuid(), exit_filter: z.boolean().optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireConnectionAccess(context.supabase, data.connection_id);
    const { installRedirectScript } = await import("./shopify/theme-script.server");
    return installRedirectScript(context.supabase, data.connection_id, {
      exitFilter: data.exit_filter === true,
    });
  });

export const removeVitrineScript = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    await requireConnectionAccess(context.supabase, data.connection_id);
    const { removeRedirectScript } = await import("./shopify/theme-script.server");
    return removeRedirectScript(data.connection_id);
  });

// ---------------------------------------------------------------------------
// Filtro de saída: preferencia persistida + sincronização do tema.
//
// A preferência (connections.exit_filter) e o estado real do tema são
// independentes: `setExitFilter` grava a preferência e sincroniza o snippet
// gerenciado pelo Hiddenfy no tema publicado da vitrine; `resyncExitFilter`
// reaplica a preferência (usado após troca de domínios, que muda o host
// autorizado do filtro).
// ---------------------------------------------------------------------------

async function updateExitFilterPreference(
  db: SupabaseClient<Database>,
  connectionId: string,
  enabled: boolean,
): Promise<void> {
  const { error } = await db
    .from("connections")
    .update({ exit_filter: enabled })
    .eq("id", connectionId);
  if (error) throw new Error(error.message);
}

// Liga/desliga o filtro de saída: persiste a preferência e sincroniza o
// snippet gerenciado no tema (idempotente). Não altera o comportamento de
// checkout nem o snippet principal de redirecionamento.
export const setExitFilter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ connection_id: z.string().uuid(), enabled: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireConnectionAccess(context.supabase, data.connection_id);
    await updateExitFilterPreference(context.supabase, data.connection_id, data.enabled);
    const { syncExitFilterSnippet } = await import("./shopify/theme-script.server");
    const result = await syncExitFilterSnippet(context.supabase, data.connection_id, {
      enabled: data.enabled,
    });
    return { ...result, enabled: data.enabled };
  });

// Reaplica a preferência persistida no tema (ex.: após mudar o checkout_domain,
// que altera o host autorizado do filtro). Não muda a preferência.
export const resyncExitFilter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => idInput.parse(d))
  .handler(async ({ data, context }) => {
    await requireConnectionAccess(context.supabase, data.connection_id);
    const { data: conn, error } = await context.supabase
      .from("connections")
      .select("exit_filter")
      .eq("id", data.connection_id)
      .single();
    if (error) throw new Error(error.message);
    const { syncExitFilterSnippet } = await import("./shopify/theme-script.server");
    const result = await syncExitFilterSnippet(context.supabase, data.connection_id, {
      enabled: conn?.exit_filter === true,
    });
    return { ...result, enabled: conn?.exit_filter === true };
  });
