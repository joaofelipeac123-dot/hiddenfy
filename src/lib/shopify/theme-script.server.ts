// Server-only: instala/remove/verifica o script de redirecionamento no tema
// publicado (role MAIN) da vitrine via Admin GraphQL (themes, themeFilesUpsert,
// themeFilesDelete). Exige loja Vitrine conectada com read_themes + write_themes
// — para apps do próprio lojista (não distribuídos publicamente) a Shopify não
// exige exemption. Se o lojista trocar de tema, o status acusa e ele reinstala.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

import { validateExitFilterHosts } from "@/lib/exit-filter";

import { MAPPINGS_BUCKET, mappingObjectPath } from "../shop.server";
import { missingScopes, THEME_SCOPES } from "./credentials";
import { ensureFreshToken, graphQl, loadConnectedStore, patchStoreQuietly } from "./sync.server";
import {
  buildExitFilterSnippet,
  buildSnippet,
  EXIT_FILTER_SNIPPET_FILENAME,
  hasExitFilterBlock,
  hasRenderBlock,
  injectExitFilterBlock,
  injectRenderBlock,
  LAYOUT_FILENAME,
  removeExitFilterBlock,
  removeRenderBlock,
  SNIPPET_FILENAME,
} from "./theme-script";

type DB = SupabaseClient<Database>;
type StoreRow = Database["public"]["Tables"]["shopify_stores"]["Row"];

const MAIN_THEME_QUERY = `
  query VinculoMainTheme($filenames: [String!]!) {
    themes(first: 1, roles: [MAIN]) {
      nodes {
        id
        name
        files(filenames: $filenames, first: 10) {
          nodes {
            filename
            body { ... on OnlineStoreThemeFileBodyText { content } }
          }
        }
      }
    }
  }
`;

const UPSERT_MUTATION = `
  mutation VinculoThemeFilesUpsert($themeId: ID!, $files: [OnlineStoreThemeFilesUpsertFileInput!]!) {
    themeFilesUpsert(themeId: $themeId, files: $files) {
      upsertedThemeFiles { filename }
      userErrors { filename code message }
    }
  }
`;

const DELETE_MUTATION = `
  mutation VinculoThemeFilesDelete($themeId: ID!, $files: [String!]!) {
    themeFilesDelete(themeId: $themeId, files: $files) {
      deletedThemeFiles { filename }
      userErrors { filename code message }
    }
  }
`;

type UserError = { filename?: string | null; code?: string | null; message: string };

export type MainTheme = {
  id: string;
  name: string;
  layout: string | null;
  snippetExists: boolean;
  exitFilterSnippetExists: boolean;
  // Conteúdo atual do snippet do filtro (null = não existe no tema). Permite
  // detectar divergência (host antigo) e reescrever só o que é do Hiddenfy.
  exitFilterSnippetContent: string | null;
};

async function fetchMainTheme(shop: string, token: string): Promise<MainTheme> {
  const data = await graphQl<{
    themes: {
      nodes: {
        id: string;
        name: string;
        files: { nodes: { filename: string; body: { content?: string } | null }[] };
      }[];
    };
  }>(shop, token, MAIN_THEME_QUERY, {
    filenames: [LAYOUT_FILENAME, SNIPPET_FILENAME, EXIT_FILTER_SNIPPET_FILENAME],
  });
  const theme = data.themes.nodes[0];
  if (!theme) throw new Error("Nenhum tema publicado encontrado na loja vitrine.");
  const layoutNode = theme.files.nodes.find((f) => f.filename === LAYOUT_FILENAME);
  const snippetNode = theme.files.nodes.find((f) => f.filename === SNIPPET_FILENAME);
  const exitNode = theme.files.nodes.find((f) => f.filename === EXIT_FILTER_SNIPPET_FILENAME);
  return {
    id: theme.id,
    name: theme.name,
    layout: layoutNode?.body?.content ?? null,
    snippetExists: !!snippetNode,
    exitFilterSnippetExists: !!exitNode,
    exitFilterSnippetContent: exitNode?.body?.content ?? null,
  };
}

function throwUserErrors(action: string, errors: UserError[]): void {
  if (errors.length === 0) return;
  const first = errors[0]!;
  throw new Error(
    `${action}: ${first.message}${first.filename ? ` (${first.filename})` : ""}${first.code ? ` [${first.code}]` : ""}`,
  );
}

async function upsertFiles(
  shop: string,
  token: string,
  themeId: string,
  files: { filename: string; value: string }[],
): Promise<void> {
  const data = await graphQl<{ themeFilesUpsert: { userErrors: UserError[] } }>(
    shop,
    token,
    UPSERT_MUTATION,
    {
      themeId,
      files: files.map((f) => ({ filename: f.filename, body: { type: "TEXT", value: f.value } })),
    },
  );
  throwUserErrors("Falha ao gravar arquivos no tema", data.themeFilesUpsert.userErrors);
}

async function deleteFiles(
  shop: string,
  token: string,
  themeId: string,
  files: string[],
): Promise<void> {
  const data = await graphQl<{ themeFilesDelete: { userErrors: UserError[] } }>(
    shop,
    token,
    DELETE_MUTATION,
    { themeId, files },
  );
  // Arquivo já inexistente não é erro para "remover".
  const relevant = data.themeFilesDelete.userErrors.filter(
    (e) => !/not[_ ]found|does not exist|não/i.test(`${e.code ?? ""} ${e.message}`),
  );
  throwUserErrors("Falha ao remover arquivos do tema", relevant);
}

// Loja vitrine conectada e com escopos de tema; senão lança motivo em pt-BR.
async function requireVitrineWithThemeScopes(connectionId: string): Promise<StoreRow> {
  const row = await loadConnectedStore(connectionId, "vitrine");
  if (!row) {
    throw new Error(
      "Conecte a loja Vitrine (com os escopos read_themes e write_themes) antes de instalar o script.",
    );
  }
  const missing = missingScopes(row.scopes, THEME_SCOPES);
  if (missing.length > 0) {
    throw new Error(
      `O app da vitrine não tem os escopos ${missing.join(", ")}. Adicione-os na versão do app ` +
        "no Dev Dashboard, reinstale o app na loja e reconecte a Vitrine.",
    );
  }
  return row;
}

function publicMapUrl(db: DB, connectionId: string): string {
  return db.storage.from(MAPPINGS_BUCKET).getPublicUrl(mappingObjectPath(connectionId)).data
    .publicUrl;
}

// Host autorizado do filtro de saída: SEMPRE derivado do checkout_domain da
// conexão (fonte única de verdade) e validado no servidor — nada fixo no
// código e nenhuma entrada arbitrária.
async function exitFilterHostsFor(db: DB, connectionId: string): Promise<string[]> {
  const { data: conn } = await db
    .from("connections")
    .select("checkout_domain")
    .eq("id", connectionId)
    .single();
  return validateExitFilterHosts([conn?.checkout_domain ?? ""]);
}

export type InstallResult = { themeId: string; themeName: string; layoutChanged: boolean };

// Grava (sempre) o snippet com o script atual e injeta o render no layout se
// ainda não estiver lá. Reinstalar em um tema novo = chamar de novo.
// opts.exitFilter: instala também o filtro de saída opcional (snippet
// vinculo-exit-filter posicionado após <html>, antes do interceptor da
// Shopify). Sem opts.exitFilter, um filtro previamente instalado é REMOVIDO
// (desativação explícita via reinstalação).
export type InstallOptions = { exitFilter?: boolean };

export async function installRedirectScript(
  db: DB,
  connectionId: string,
  opts: InstallOptions = {},
): Promise<InstallResult & { exitFilter: boolean }> {
  const row = await requireVitrineWithThemeScopes(connectionId);
  const token = await ensureFreshToken(row);
  const theme = await fetchMainTheme(row.shop_domain, token);
  if (theme.layout === null) {
    throw new Error(`Arquivo ${LAYOUT_FILENAME} não encontrado no tema publicado (${theme.name}).`);
  }
  // Filtro de saída: host autorizado vem SEMPRE do checkout_domain desta
  // conexão (validado). A posição antes de <head> é obrigatória; sem tag
  // <html> reconhecível, recusamos ANTES de gravar qualquer coisa.
  let exitHosts: string[] | null = null;
  if (opts.exitFilter) {
    exitHosts = await exitFilterHostsFor(db, connectionId);
  }
  let newLayout = injectRenderBlock(theme.layout);
  if (exitHosts) {
    const withExit = injectExitFilterBlock(newLayout);
    if (withExit === null) {
      throw new Error(
        "Não foi possível posicionar o filtro de saída: o layout do tema não tem tag <html> reconhecível.",
      );
    }
    newLayout = withExit;
  } else {
    newLayout = removeExitFilterBlock(newLayout);
  }
  const files = [
    { filename: SNIPPET_FILENAME, value: buildSnippet(publicMapUrl(db, connectionId)) },
  ];
  if (exitHosts) {
    files.push({
      filename: EXIT_FILTER_SNIPPET_FILENAME,
      value: buildExitFilterSnippet(exitHosts),
    });
  }
  const layoutChanged = newLayout !== theme.layout;
  if (layoutChanged) files.push({ filename: LAYOUT_FILENAME, value: newLayout });
  await upsertFiles(row.shop_domain, token, theme.id, files);
  // Filtro desativado: remove o snippet antigo para não deixar órfão no tema.
  if (!exitHosts && theme.exitFilterSnippetExists) {
    await deleteFiles(row.shop_domain, token, theme.id, [EXIT_FILTER_SNIPPET_FILENAME]);
  }
  await patchStoreQuietly(connectionId, "vitrine", {
    script_theme_id: theme.id,
    script_theme_name: theme.name,
    script_installed_at: new Date().toISOString(),
  });
  return { themeId: theme.id, themeName: theme.name, layoutChanged, exitFilter: !!exitHosts };
}

// ---------------------------------------------------------------------------
// Sincronização do snippet de filtro de saída (idempotente).
//
// A preferência persistida (`connections.exit_filter`) e o estado real do tema
// são independentes: esta função reconcilia o tema com a preferência SEM
// tocar no snippet principal de redirecionamento (que tem ciclo de vida
// próprio) e sem alterar o comportamento de checkout.
//
// Regras:
//  - ativado  => garante o snippet `vinculo-exit-filter` no tema e o render
//    logo após <html> (antes do shopify.exit_interstitial);
//  - desativado => remove APENAS o snippet/render do filtro, mantendo o
//    snippet principal e o redirecionamento de checkout intactos;
//  - idempotente => rodar de novo não muda nada (nenhum write desnecessário).
// ---------------------------------------------------------------------------
export type ExitFilterSyncResult = {
  themeId: string;
  themeName: string;
  /** true = o filtro está ativo no tema ao final da sincronização. */
  exitFilterInstalled: boolean;
  /** O layout do tema foi alterado (render do filtro adicionado/removido). */
  layoutChanged: boolean;
};

export async function syncExitFilterSnippet(
  db: DB,
  connectionId: string,
  opts: { enabled: boolean },
): Promise<ExitFilterSyncResult> {
  const row = await requireVitrineWithThemeScopes(connectionId);
  const token = await ensureFreshToken(row);
  const theme = await fetchMainTheme(row.shop_domain, token);
  if (theme.layout === null) {
    throw new Error(`Arquivo ${LAYOUT_FILENAME} não encontrado no tema publicado (${theme.name}).`);
  }

  // Hosts autorizados: sempre derivados do checkout_domain da conexão.
  // Ativar com host inválido é um ERRO (não um "desligar silencioso"): engolir
  // a exceção aqui removeria o filtro do tema sem o lojista pedir.
  let exitHosts: string[] = [];
  if (opts.enabled) {
    exitHosts = await exitFilterHostsFor(db, connectionId);
  }
  const shouldBeInstalled = opts.enabled && exitHosts.length > 0;

  let newLayout = theme.layout;
  if (shouldBeInstalled) {
    const withExit = injectExitFilterBlock(newLayout);
    if (withExit === null) {
      throw new Error(
        "Não foi possível posicionar o filtro de saída: o layout do tema não tem tag <html> reconhecível.",
      );
    }
    newLayout = withExit;
  } else {
    newLayout = removeExitFilterBlock(newLayout);
  }

  const layoutChanged = newLayout !== theme.layout;
  const expectedSnippet = shouldBeInstalled ? buildExitFilterSnippet(exitHosts) : null;
  const snippetMatches =
    expectedSnippet !== null && theme.exitFilterSnippetContent === expectedSnippet;

  // Só grava quando algo MUDA de fato (idempotência: sem writes redundantes).
  const files: { filename: string; value: string }[] = [];
  if (expectedSnippet !== null && !snippetMatches) {
    files.push({ filename: EXIT_FILTER_SNIPPET_FILENAME, value: expectedSnippet });
  }
  if (layoutChanged) {
    files.push({ filename: LAYOUT_FILENAME, value: newLayout });
  }
  if (files.length > 0) {
    await upsertFiles(row.shop_domain, token, theme.id, files);
  }

  // Desativado: remove o snippet do filtro (somente o dele) para não deixar
  // órfão no tema. O snippet principal de redirecionamento NÃO é tocado.
  if (!shouldBeInstalled && theme.exitFilterSnippetExists) {
    await deleteFiles(row.shop_domain, token, theme.id, [EXIT_FILTER_SNIPPET_FILENAME]);
  }

  // Ativo = render no layout + snippet gravado (idempotente: gravamos acima
  // se o conteúdo divergia, ou o snippet já era o esperado).
  const exitFilterInstalled = shouldBeInstalled && hasExitFilterBlock(newLayout);

  return { themeId: theme.id, themeName: theme.name, exitFilterInstalled, layoutChanged };
}

export async function removeRedirectScript(
  connectionId: string,
): Promise<{ themeId: string; themeName: string }> {
  const row = await requireVitrineWithThemeScopes(connectionId);
  const token = await ensureFreshToken(row);
  const theme = await fetchMainTheme(row.shop_domain, token);
  if (theme.layout !== null) {
    let next = removeRenderBlock(theme.layout);
    next = removeExitFilterBlock(next);
    if (next !== theme.layout) {
      await upsertFiles(row.shop_domain, token, theme.id, [
        { filename: LAYOUT_FILENAME, value: next },
      ]);
    }
  }
  const doomed = [
    theme.snippetExists ? SNIPPET_FILENAME : null,
    theme.exitFilterSnippetExists ? EXIT_FILTER_SNIPPET_FILENAME : null,
  ].filter((f): f is string => f !== null);
  if (doomed.length > 0) await deleteFiles(row.shop_domain, token, theme.id, doomed);
  await patchStoreQuietly(connectionId, "vitrine", {
    script_theme_id: null,
    script_theme_name: null,
    script_installed_at: null,
  });
  return { themeId: theme.id, themeName: theme.name };
}

export type RedirectScriptStatus =
  | { available: false; reason: string }
  | {
      available: true;
      themeId: string;
      themeName: string;
      installed: boolean;
      // Tema em que o painel instalou pela última vez (null = nunca instalou).
      installedThemeId: string | null;
      installedThemeName: string | null;
      installedAt: string | null;
      themeChanged: boolean;
      // Filtro de saída opcional (snippet antes do interceptor da Shopify).
      exitFilterInstalled: boolean;
      exitFilterHosts: string[];
    };

// Lê o tema publicado e diz se o script está de fato lá (render no layout +
// snippet presente). Detecta troca de tema comparando com o último instalado.
export async function getRedirectScriptStatus(
  connectionId: string,
  db: DB,
): Promise<RedirectScriptStatus> {
  const row = await loadConnectedStore(connectionId, "vitrine");
  if (!row) return { available: false, reason: "Loja Vitrine não conectada." };
  const missing = missingScopes(row.scopes, THEME_SCOPES);
  if (missing.length > 0) {
    return {
      available: false,
      reason: `O app da vitrine não tem os escopos ${missing.join(", ")} — instalação automática indisponível. Use a aba Script.`,
    };
  }
  const token = await ensureFreshToken(row);
  const theme = await fetchMainTheme(row.shop_domain, token);
  const installed = theme.layout !== null && hasRenderBlock(theme.layout) && theme.snippetExists;
  const { data: conn } = await db
    .from("connections")
    .select("checkout_domain")
    .eq("id", connectionId)
    .single();
  let exitFilterHosts: string[] = [];
  try {
    exitFilterHosts = conn?.checkout_domain ? validateExitFilterHosts([conn.checkout_domain]) : [];
  } catch {
    exitFilterHosts = [];
  }
  return {
    available: true,
    themeId: theme.id,
    themeName: theme.name,
    installed,
    installedThemeId: row.script_theme_id,
    installedThemeName: row.script_theme_name,
    installedAt: row.script_installed_at,
    themeChanged: row.script_theme_id !== null && row.script_theme_id !== theme.id,
    exitFilterInstalled:
      theme.layout !== null && hasExitFilterBlock(theme.layout) && theme.exitFilterSnippetExists,
    exitFilterHosts,
  };
}
