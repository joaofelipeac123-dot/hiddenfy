import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  Code2,
  KeyRound,
  Link2,
  Loader2,
  RefreshCw,
  ShoppingCart,
  Store,
  Trash2,
  Unplug,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ShopifyCredentialsDialog } from "@/components/ShopifyCredentialsDialog";
import {
  disconnectShopify,
  getShopifyStatus,
  getVitrineScriptStatus,
  installVitrineScript,
  removeVitrineScript,
  saveShopifyCredentials,
  setExitFilter,
  startShopifyConnect,
} from "@/lib/shop.functions";
import { missingScopes, THEME_SCOPES } from "@/lib/shopify/credentials";
import {
  SHOPIFY_SIDES,
  SIDE_LABEL,
  connectErrorMessage,
  formatScopes,
  shopifyStatusInfo,
  syncModeLabel,
  type ShopifySide,
  type StatusTone,
} from "@/lib/shopify/messages";

type StoreStatus = Awaited<ReturnType<typeof getShopifyStatus>>[number];

const toneClass: Record<StatusTone, string> = {
  success: "bg-success text-success-foreground",
  warning: "bg-warning text-warning-foreground",
  destructive: "bg-destructive text-destructive-foreground",
  muted: "bg-muted text-muted-foreground",
};

function redirectBrowser(url: string) {
  window.location.assign(url);
}

export function ShopifyStoresPanel({
  connectionId,
  vitrineDomain,
  checkoutDomain,
  exitFilter = false,
  onRedirect = redirectBrowser,
}: {
  connectionId: string;
  vitrineDomain: string;
  checkoutDomain: string;
  /** Preferência persistida do filtro de saída (connections.exit_filter). */
  exitFilter?: boolean;
  onRedirect?: (url: string) => void;
}) {
  const statusFn = useServerFn(getShopifyStatus);
  const status = useQuery({
    queryKey: ["shopify-status", connectionId],
    queryFn: () => statusFn({ data: { connection_id: connectionId } }),
  });
  const domains: Record<ShopifySide, string> = {
    vitrine: vitrineDomain,
    checkout: checkoutDomain,
  };
  // Falha sem dados em cache: o estado real das lojas é desconhecido — não
  // apresentar como "Não conectada" nem oferecer ações.
  const unavailable = !status.data && !!status.error;

  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-semibold">Lojas Shopify</h2>
        <p className="text-sm text-muted-foreground">
          Conecte cada lado com o app criado pelo lojista no Dev Dashboard da Shopify (Client ID +
          Client Secret). Sem loja conectada, o sync usa o modo público /products.json.
        </p>
      </div>
      {status.error && (
        <p className="text-sm text-destructive">
          Não foi possível carregar o status Shopify: {(status.error as Error).message}
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {SHOPIFY_SIDES.map((side) => (
          <StoreCard
            key={side}
            side={side}
            connectionId={connectionId}
            domains={domains}
            store={status.data?.find((s) => s.side === side)}
            loading={status.isLoading}
            unavailable={unavailable}
            exitFilter={exitFilter}
            onRedirect={onRedirect}
          />
        ))}
      </div>
    </section>
  );
}

function StoreCard({
  side,
  connectionId,
  domains,
  store,
  loading,
  unavailable,
  exitFilter,
  onRedirect,
}: {
  side: ShopifySide;
  connectionId: string;
  domains: Record<ShopifySide, string>;
  store?: StoreStatus | undefined;
  loading: boolean;
  unavailable: boolean;
  exitFilter: boolean;
  onRedirect: (url: string) => void;
}) {
  const qc = useQueryClient();
  const startFn = useServerFn(startShopifyConnect);
  const saveFn = useServerFn(saveShopifyCredentials);
  const disconnectFn = useServerFn(disconnectShopify);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ["shopify-status", connectionId] });
    qc.invalidateQueries({ queryKey: ["vitrine-script", connectionId] });
    qc.invalidateQueries({ queryKey: ["connection", connectionId] });
    qc.invalidateQueries({ queryKey: ["connections"] });
  };

  // Legado (Fases 2–5): lojas conectadas pelo OAuth do app único continuam
  // podendo reautorizar pelo mesmo caminho.
  const oauthM = useMutation({
    mutationFn: (shopDomain: string) =>
      startFn({ data: { connection_id: connectionId, side, shop: shopDomain } }),
    onSuccess: (r) => onRedirect(r.url),
    onError: (e) => toast.error(connectErrorMessage(e), { duration: 10000 }),
  });
  // Reconectar com o Client ID/Secret já salvos (sem pedir o secret de novo).
  const reconnectM = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          connection_id: connectionId,
          side,
          shop: store!.shop_domain,
          client_id: store!.client_id ?? "",
        },
      }),
    onSuccess: (r) => {
      toast.success(`Loja ${SIDE_LABEL[side]} reconectada: ${r.shopDomain}.`);
      refreshAll();
    },
    onError: (e) => {
      const msg = connectErrorMessage(e);
      if (/Client Secret/i.test(msg)) setDialogOpen(true);
      toast.error(msg, { duration: 10000 });
    },
  });
  const disconnectM = useMutation({
    mutationFn: () => disconnectFn({ data: { connection_id: connectionId, side } }),
    onSuccess: () => {
      qc.setQueryData<StoreStatus[]>(["shopify-status", connectionId], (old) =>
        old?.filter((s) => s.side !== side),
      );
      refreshAll();
      setConfirmOpen(false);
      toast.success(`Loja ${SIDE_LABEL[side]} desconectada. Variantes e matches foram mantidos.`);
    },
    onError: (e: Error) => toast.error(e.message, { duration: 10000 }),
  });

  const info = shopifyStatusInfo(store?.status);
  const Icon = side === "vitrine" ? Store : ShoppingCart;
  const busy = oauthM.isPending || reconnectM.isPending || disconnectM.isPending;
  const ready = !loading && !unavailable;
  const isCredentials = store?.auth_mode === "credentials";
  const canManageTheme =
    side === "vitrine" && !!store && missingScopes(store.scopes, THEME_SCOPES).length === 0;

  return (
    <div
      className="rounded-xl border bg-card p-5"
      data-testid={`shopify-store-${side}`}
      aria-label={`Loja Shopify ${SIDE_LABEL[side]}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="flex items-center gap-1.5 font-semibold">
            <Icon className="h-4 w-4" /> {SIDE_LABEL[side]}
          </h3>
          <p className="font-mono text-xs text-muted-foreground">
            Domínio da conexão: {domains[side]}
          </p>
        </div>
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : unavailable ? (
          <Badge className={`${toneClass.warning} border-0 font-medium`}>Status indisponível</Badge>
        ) : (
          <Badge className={`${toneClass[info.tone]} border-0 font-medium`}>{info.label}</Badge>
        )}
      </div>

      {ready && store && (
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Loja conectada</dt>
          <dd className="break-all font-mono font-medium">{store.shop_domain}</dd>
          <dt className="text-muted-foreground">Modo</dt>
          <dd>
            {isCredentials ? (
              <span className="inline-flex items-center gap-1">
                <KeyRound className="h-3.5 w-3.5" /> App do lojista
                {store.client_id && (
                  <span className="font-mono text-xs text-muted-foreground">
                    · Client ID {store.client_id.slice(0, 8)}…
                  </span>
                )}
              </span>
            ) : (
              "OAuth (app único)"
            )}
          </dd>
          <dt className="text-muted-foreground">Moeda</dt>
          <dd>{store.currency ?? "—"}</dd>
          <dt className="text-muted-foreground">Escopos</dt>
          <dd className="font-mono text-xs leading-5">{formatScopes(store.scopes)}</dd>
          <dt className="text-muted-foreground">Conectada em</dt>
          <dd>{store.connected_at ? new Date(store.connected_at).toLocaleString("pt-BR") : "—"}</dd>
        </dl>
      )}
      {ready && store?.last_error && (
        <p className="mt-3 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
          {store.last_error}
        </p>
      )}
      {ready && (
        <p className="mt-3 text-xs text-muted-foreground">{syncModeLabel(store?.status)}</p>
      )}
      {unavailable && (
        <p className="mt-3 text-xs text-muted-foreground">
          Não foi possível verificar a loja Shopify deste lado. Recarregue a página para tentar
          novamente.
        </p>
      )}

      {ready && !store && (
        <div className="mt-4">
          <Button onClick={() => setDialogOpen(true)}>
            <Link2 className="mr-2 h-4 w-4" /> Conectar
          </Button>
        </div>
      )}

      {ready && store && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={store.status === "connected" ? "outline" : "default"}
            onClick={() => (isCredentials ? reconnectM.mutate() : oauthM.mutate(store.shop_domain))}
            disabled={busy}
          >
            {oauthM.isPending || reconnectM.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            Reconectar
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDialogOpen(true)} disabled={busy}>
            <KeyRound className="mr-2 h-4 w-4" /> Trocar credenciais
          </Button>
          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogTrigger asChild>
              <Button size="sm" variant="ghost" disabled={busy}>
                <Unplug className="mr-2 h-4 w-4" /> Desconectar
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Desconectar loja {SIDE_LABEL[side]}?</AlertDialogTitle>
                <AlertDialogDescription>
                  A loja <span className="font-mono">{store.shop_domain}</span> será desconectada e
                  as credenciais/tokens apagados. Variantes e matches já sincronizados serão
                  mantidos; a moeda detectada para este lado será removida e o próximo sync usará o
                  modo público /products.json.
                  {canManageTheme &&
                    " O script já instalado no tema não é removido — use “Remover script” antes, se quiser."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={disconnectM.isPending}>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  disabled={disconnectM.isPending}
                  onClick={(e) => {
                    // Mantém o diálogo aberto até a resposta do servidor.
                    e.preventDefault();
                    disconnectM.mutate();
                  }}
                >
                  {disconnectM.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Desconectar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}

      {ready && store && canManageTheme && (
        <ScriptStatusBlock
          connectionId={connectionId}
          enabled={store.status === "connected"}
          exitFilter={exitFilter}
        />
      )}

      <ShopifyCredentialsDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        connectionId={connectionId}
        initialSide={side}
        domains={domains}
        initial={
          store ? { shop: store.shop_domain, clientId: store.client_id ?? undefined } : undefined
        }
        onSaved={refreshAll}
      />
    </div>
  );
}

// Estado real do script no tema publicado da vitrine + instalar/reinstalar/remover.
function ScriptStatusBlock({
  connectionId,
  enabled,
  exitFilter,
}: {
  connectionId: string;
  enabled: boolean;
  exitFilter: boolean;
}) {
  const qc = useQueryClient();
  const statusFn = useServerFn(getVitrineScriptStatus);
  const installFn = useServerFn(installVitrineScript);
  const removeFn = useServerFn(removeVitrineScript);
  const setExitFilterFn = useServerFn(setExitFilter);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Preferência do lojista (persistida em connections.exit_filter). O switch
  // reflete a preferência; o estado real no tema é lido da Shopify.
  const [filterPref, setFilterPref] = useState<boolean>(exitFilter);
  const status = useQuery({
    queryKey: ["vitrine-script", connectionId],
    queryFn: () => statusFn({ data: { connection_id: connectionId } }),
    enabled,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["vitrine-script", connectionId] });
    qc.invalidateQueries({ queryKey: ["shopify-status", connectionId] });
    qc.invalidateQueries({ queryKey: ["connection", connectionId] });
  };
  // Persiste a preferência E sincroniza o snippet gerenciado no tema.
  const filterM = useMutation({
    mutationFn: (enabled: boolean) =>
      setExitFilterFn({ data: { connection_id: connectionId, enabled } }),
    onSuccess: (r) => {
      setFilterPref(r.enabled);
      toast.success(
        r.enabled
          ? "Filtro de saída ativado: o snippet foi sincronizado no tema."
          : "Filtro de saída desativado: o snippet do filtro foi removido do tema.",
      );
      refresh();
    },
    onError: (e: Error) => {
      setFilterPref(exitFilter);
      toast.error(e.message, { duration: 12000 });
    },
  });
  const installM = useMutation({
    mutationFn: () =>
      installFn({
        data: {
          connection_id: connectionId,
          exit_filter: filterPref,
        },
      }),
    onSuccess: (r) => {
      toast.success(
        r.exitFilter
          ? `Script de redirecionamento e filtro de saída instalados no tema “${r.themeName}”.`
          : `Script de redirecionamento instalado no tema “${r.themeName}”.`,
      );
      refresh();
    },
    onError: (e: Error) => toast.error(e.message, { duration: 12000 }),
  });
  const removeM = useMutation({
    mutationFn: () => removeFn({ data: { connection_id: connectionId } }),
    onSuccess: (r) => {
      toast.success(`Script removido do tema “${r.themeName}”.`);
      setConfirmOpen(false);
      refresh();
    },
    onError: (e: Error) => toast.error(e.message, { duration: 12000 }),
  });
  const busy = installM.isPending || removeM.isPending || filterM.isPending;
  const s = status.data;

  return (
    <div className="mt-4 rounded-lg border bg-muted/30 p-3 text-sm" data-testid="vitrine-script">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Code2 className="h-4 w-4" /> Script de redirecionamento no tema
        </span>
        {!enabled ? (
          <Badge className={`${toneClass.muted} border-0`}>Loja não conectada</Badge>
        ) : status.isLoading ? (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Verificando tema…
          </span>
        ) : s?.available && s.installed ? (
          <Badge className={`${toneClass.success} border-0`}>Script instalado</Badge>
        ) : s?.available ? (
          <Badge className={`${toneClass.warning} border-0`}>Script não instalado</Badge>
        ) : null}
      </div>

      {enabled && status.error && (
        <p className="mt-2 text-xs text-destructive">
          Não foi possível verificar o tema: {(status.error as Error).message}
        </p>
      )}
      {enabled && s && !s.available && (
        <p className="mt-2 text-xs text-muted-foreground">{s.reason}</p>
      )}
      {enabled && s?.available && (
        <div className="mt-2 space-y-1 text-xs text-muted-foreground">
          <p>
            Tema publicado: <span className="font-medium text-foreground">{s.themeName}</span>
            {s.installed && s.installedAt
              ? ` · instalado em ${new Date(s.installedAt).toLocaleString("pt-BR")}`
              : ""}
          </p>
          {s.themeChanged && !s.installed && (
            <p className="text-warning-foreground">
              O tema publicado mudou
              {s.installedThemeName ? ` (antes: “${s.installedThemeName}”)` : ""}. Reinstale o
              script para o redirecionamento voltar a funcionar.
            </p>
          )}
          {!s.installed && !s.themeChanged && (
            <p>O script ainda não está no tema atual. Instale para ativar o redirecionamento.</p>
          )}
        </div>
      )}

      {enabled && s?.available && (
        <div className="mt-3 space-y-1">
          <Label className="flex items-center gap-2 font-normal text-xs text-muted-foreground">
            <Switch
              checked={filterPref}
              onCheckedChange={(v) => {
                setFilterPref(v);
                filterM.mutate(v);
              }}
              disabled={busy}
            />
            Filtro de saída — evita o aviso “Are you sure you want to leave…”
          </Label>
          <p className="text-[11px] text-muted-foreground">
            Autoriza somente o host de checkout desta conexão
            {s.exitFilterHosts.length > 0 ? ` (${s.exitFilterHosts.join(", ")})` : ""} no aviso de
            saída da Shopify, instalando um snippet antes do interceptor. A preferência fica salva;
            o snippet do filtro é sincronizado no tema sem mexer no redirecionamento de checkout.
            Recurso experimental: se a Shopify mudar o interceptor, o aviso apenas volta.
          </p>
          {filterPref !== s.exitFilterInstalled && (
            <p className="text-[11px] text-muted-foreground">
              {filterPref
                ? "Preferência ativa, mas o filtro ainda não está no tema publicado."
                : "Preferência desligada, mas o filtro ainda está no tema publicado."}
            </p>
          )}
        </div>
      )}

      {enabled && (s?.available || status.error) && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={s?.available && s.installed ? "outline" : "default"}
            onClick={() => installM.mutate()}
            disabled={busy}
          >
            {installM.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            {s?.available && (s.installed || s.installedThemeId)
              ? "Reinstalar script"
              : "Instalar script"}
          </Button>
          {s?.available && s.installed && (
            <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="ghost" disabled={busy}>
                  <Trash2 className="mr-2 h-4 w-4" /> Remover script
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remover o script do tema?</AlertDialogTitle>
                  <AlertDialogDescription>
                    O redirecionamento para o checkout deixa de funcionar na vitrine até o script
                    ser instalado de novo. O snippet e a linha no layout/theme.liquid do tema “
                    {s.themeName}” serão removidos.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={removeM.isPending}>Cancelar</AlertDialogCancel>
                  <AlertDialogAction
                    disabled={removeM.isPending}
                    onClick={(e) => {
                      e.preventDefault();
                      removeM.mutate();
                    }}
                  >
                    {removeM.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Remover
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      )}
    </div>
  );
}
