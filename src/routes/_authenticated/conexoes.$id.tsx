import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
  ChevronsUpDown,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  publishMapping,
  removeMatch,
  resyncExitFilter as resyncExitFilterFn,
  setManualMatch,
  syncStore,
} from "@/lib/shop.functions";
import {
  cleanDomain,
  loadConnectionData,
  mapUrl,
  money,
  samePrice,
  type Connection,
  type Variant,
} from "@/lib/data";
import { isValidShopDomain } from "@/lib/domains";
import { buildScript } from "@/lib/script-template";
import { ShopifyStoresPanel } from "@/components/ShopifyStoresPanel";
import { parseShopifyReturnSearch, useShopifyOAuthReturn } from "@/hooks/use-shopify-oauth-return";

export const Route = createFileRoute("/_authenticated/conexoes/$id")({
  // Retorno do callback OAuth da Shopify (?connected= / ?shopify_error=).
  validateSearch: parseShopifyReturnSearch,
  head: () => ({
    meta: [
      { title: "Conexão · Hiddenfy" },
      { name: "description", content: "Detalhes, variantes e script de uma conexão." },
      { property: "og:title", content: "Conexão · Hiddenfy" },
      { property: "og:description", content: "Detalhes, variantes e script de uma conexão." },
    ],
  }),
  component: DetailPage,
});

function DetailPage() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const qc = useQueryClient();
  const conn = useQuery({
    queryKey: ["connection", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("connections").select("*").eq("id", id).single();
      if (error) throw new Error(error.message);
      return data;
    },
  });
  const sync = useServerFn(syncStore);
  const publish = useServerFn(publishMapping);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["connection", id] });
    qc.invalidateQueries({ queryKey: ["connection-data", id] });
    qc.invalidateQueries({ queryKey: ["connections"] });
  };
  const clearSearch = useCallback(() => navigate({ search: {}, replace: true }), [navigate]);
  const onOAuthReturn = useCallback(() => {
    qc.invalidateQueries({ queryKey: ["shopify-status", id] });
    qc.invalidateQueries({ queryKey: ["connection", id] });
    qc.invalidateQueries({ queryKey: ["connections"] });
  }, [qc, id]);
  useShopifyOAuthReturn(search, clearSearch, onOAuthReturn);
  const syncM = useMutation({
    mutationFn: () => sync({ data: { connection_id: id } }),
    onSuccess: (r) => {
      toast.success(
        `Sincronizado: ${r.vitrine} variantes na vitrine, ${r.checkout} no checkout. ${r.match.matched} casadas automaticamente. Mapeamento publicado.`,
      );
      refresh();
    },
    onError: (e: Error) => toast.error(e.message, { duration: 10000 }),
  });
  const pubM = useMutation({
    mutationFn: () => publish({ data: { connection_id: id } }),
    onSuccess: (r) => {
      toast.success(`Mapeamento publicado com ${r.count} pares.`);
      refresh();
    },
    onError: (e: Error) => toast.error(e.message, { duration: 10000 }),
  });

  if (conn.isLoading)
    return (
      <div className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
      </div>
    );
  if (conn.error || !conn.data) return <p className="text-destructive">Conexão não encontrada.</p>;
  const c = conn.data;

  return (
    <div className="space-y-6">
      <Link
        to="/conexoes"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Conexões
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{c.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <p className="font-mono text-xs text-muted-foreground">
              {c.vitrine_domain} → {c.checkout_domain}
            </p>
            <EditDomainsDialog connection={c} onSaved={refresh} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Sincronizado:{" "}
            {c.last_sync_at ? new Date(c.last_sync_at).toLocaleString("pt-BR") : "nunca"} ·
            Publicado:{" "}
            {c.last_publish_at ? new Date(c.last_publish_at).toLocaleString("pt-BR") : "nunca"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => syncM.mutate()} disabled={syncM.isPending}>
            {syncM.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}{" "}
            Sincronizar
          </Button>
          <Button variant="outline" onClick={() => pubM.mutate()} disabled={pubM.isPending}>
            {pubM.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-2 h-4 w-4" />
            )}{" "}
            Publicar mapeamento
          </Button>
        </div>
      </div>
      <ShopifyStoresPanel
        connectionId={id}
        vitrineDomain={c.vitrine_domain}
        checkoutDomain={c.checkout_domain}
        exitFilter={c.exit_filter}
      />
      <Tabs defaultValue="variantes">
        <TabsList>
          <TabsTrigger value="variantes">Variantes</TabsTrigger>
          <TabsTrigger value="script">Script</TabsTrigger>
          <TabsTrigger value="checklist">Checklist</TabsTrigger>
        </TabsList>
        <TabsContent value="variantes" className="mt-4">
          <VariantsTab
            id={id}
            checkoutDomain={c.checkout_domain}
            vitrineCurrency={c.vitrine_currency}
            checkoutCurrency={c.checkout_currency}
          />
        </TabsContent>
        <TabsContent value="script" className="mt-4">
          <ScriptTab id={id} published={!!c.last_publish_at} />
        </TabsContent>
        <TabsContent value="checklist" className="mt-4">
          <ChecklistTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

type Status = "auto" | "manual" | "sem_par" | "preco";
const PAGE = 100;

function VariantsTab({
  id,
  checkoutDomain,
  vitrineCurrency,
  checkoutCurrency,
}: {
  id: string;
  checkoutDomain: string;
  vitrineCurrency: string | null;
  checkoutCurrency: string | null;
}) {
  const data = useQuery({
    queryKey: ["connection-data", id],
    queryFn: () => loadConnectionData(id),
  });
  const [filter, setFilter] = useState<"todos" | Status>("todos");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE);

  const rows = useMemo(() => {
    if (!data.data) return [];
    const chkById = new Map(data.data.chk.map((c) => [c.variant_id, c]));
    const mById = new Map(data.data.matches.map((m) => [m.vitrine_variant_id, m]));
    return data.data.vit.map((v) => {
      const m = mById.get(v.variant_id);
      const c = m ? chkById.get(m.checkout_variant_id) : undefined;
      const priceDiff =
        !!m && !!c && !samePrice(v.price, c.price, vitrineCurrency, checkoutCurrency);
      const status: Status = !m ? "sem_par" : priceDiff ? "preco" : (m.source as Status);
      return { v, m, c, status, priceDiff };
    });
  }, [data.data, vitrineCurrency, checkoutCurrency]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter !== "todos" && r.status !== filter) return false;
      if (!s) return true;
      return [
        r.v.product_title,
        r.v.variant_title,
        r.v.sku,
        r.v.variant_id,
        r.c?.product_title,
        r.c?.variant_title,
      ].some((x) => (x ?? "").toLowerCase().includes(s));
    });
  }, [rows, filter, search]);

  if (data.isLoading)
    return (
      <div className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Carregando variantes…
      </div>
    );
  if (data.error) return <p className="text-destructive">Erro: {(data.error as Error).message}</p>;
  if (rows.length === 0)
    return (
      <div className="rounded-xl border border-dashed p-12 text-center text-muted-foreground">
        Nenhuma variante. Clique em Sincronizar.
      </div>
    );

  const counts = rows.reduce(
    (a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }),
    {} as Record<string, number>,
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Input
          placeholder="Buscar produto, variante, SKU…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setLimit(PAGE);
          }}
          className="max-w-xs"
        />
        <Select
          value={filter}
          onValueChange={(v) => {
            setFilter(v as typeof filter);
            setLimit(PAGE);
          }}
        >
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos ({rows.length})</SelectItem>
            <SelectItem value="auto">Casado automático ({counts["auto"] ?? 0})</SelectItem>
            <SelectItem value="manual">Casado manual ({counts["manual"] ?? 0})</SelectItem>
            <SelectItem value="sem_par">Sem par ({counts["sem_par"] ?? 0})</SelectItem>
            <SelectItem value="preco">Preço diferente ({counts["preco"] ?? 0})</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="p-3">Produto (vitrine)</th>
              <th className="p-3">Preço vitrine</th>
              <th className="p-3">Variante no checkout</th>
              <th className="p-3">Preço checkout</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, limit).map((r) => (
              <Row
                key={r.v.id}
                r={r}
                id={id}
                checkoutDomain={checkoutDomain}
                chk={data.data!.chk}
                vitrineCurrency={vitrineCurrency}
                checkoutCurrency={checkoutCurrency}
              />
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <p className="p-6 text-center text-muted-foreground">Nada encontrado.</p>
        )}
      </div>
      {filtered.length > limit && (
        <div className="text-center">
          <Button variant="outline" onClick={() => setLimit(limit + PAGE)}>
            Mostrar mais ({filtered.length - limit} restantes)
          </Button>
        </div>
      )}
    </div>
  );
}

const statusLabel: Record<Status, string> = {
  auto: "Casado automático",
  manual: "Casado manual",
  sem_par: "Sem par",
  preco: "Preço diferente",
};

function Row({
  r,
  id,
  checkoutDomain,
  chk,
  vitrineCurrency,
  checkoutCurrency,
}: {
  r: {
    v: Variant;
    c?: Variant | undefined;
    status: Status;
    priceDiff: boolean;
    m?: { source: string } | undefined;
  };
  id: string;
  checkoutDomain: string;
  chk: Variant[];
  vitrineCurrency: string | null;
  checkoutCurrency: string | null;
}) {
  const qc = useQueryClient();
  const setFn = useServerFn(setManualMatch);
  const rmFn = useServerFn(removeMatch);
  const onDone = () => {
    qc.invalidateQueries({ queryKey: ["connection-data", id] });
    qc.invalidateQueries({ queryKey: ["connection", id] });
  };
  const setM = useMutation({
    mutationFn: (checkout_variant_id: string) =>
      setFn({
        data: { connection_id: id, vitrine_variant_id: r.v.variant_id, checkout_variant_id },
      }),
    onSuccess: () => {
      toast.success("Match manual salvo e publicado");
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const rmM = useMutation({
    mutationFn: () => rmFn({ data: { connection_id: id, vitrine_variant_id: r.v.variant_id } }),
    onSuccess: () => {
      toast.success("Match removido e mapeamento publicado");
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const badge =
    r.status === "preco"
      ? "bg-warning text-warning-foreground"
      : r.status === "sem_par"
        ? "bg-muted text-muted-foreground"
        : "bg-success text-success-foreground";

  return (
    <tr className={`border-b last:border-0 ${r.priceDiff ? "bg-warning/60" : ""}`}>
      <td className="p-3">
        <div className="flex items-center gap-3">
          {r.v.image_url ? (
            <img
              src={r.v.image_url}
              alt=""
              className="h-10 w-10 rounded object-cover"
              loading="lazy"
            />
          ) : (
            <div className="h-10 w-10 rounded bg-muted" />
          )}
          <div className="min-w-0">
            <div className="font-medium">{r.v.product_title}</div>
            <div className="text-xs text-muted-foreground">
              {r.v.variant_title}
              {r.v.sku ? ` · ${r.v.sku}` : ""}
            </div>
          </div>
        </div>
      </td>
      <td className="p-3 tabular-nums">{money(r.v.price, vitrineCurrency)}</td>
      <td className="p-3">
        <CheckoutPicker
          chk={chk}
          current={r.c}
          onPick={(vid) => setM.mutate(vid)}
          busy={setM.isPending}
          currency={checkoutCurrency}
        />
      </td>
      <td className="p-3 tabular-nums">{r.c ? money(r.c.price, checkoutCurrency) : "—"}</td>
      <td className="p-3">
        <Badge className={`${badge} border-0 font-medium`}>
          {statusLabel[r.status]}
          {r.status === "preco" && r.m ? ` (${r.m.source === "manual" ? "manual" : "auto"})` : ""}
        </Badge>
      </td>
      <td className="p-3">
        <div className="flex justify-end gap-1">
          {r.c && (
            <Button variant="ghost" size="sm" asChild>
              <a
                href={`https://${checkoutDomain}/cart/${r.c.variant_id}:1`}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink className="mr-1 h-3.5 w-3.5" /> Testar link
              </a>
            </Button>
          )}
          {r.m && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => rmM.mutate()}
              disabled={rmM.isPending}
              aria-label="Remover match"
            >
              {rmM.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}

function CheckoutPicker({
  chk,
  current,
  onPick,
  busy,
  currency,
}: {
  chk: Variant[];
  current?: Variant | undefined;
  onPick: (id: string) => void;
  busy: boolean;
  currency: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s
      ? chk.filter((c) =>
          [c.product_title, c.variant_title, c.sku, c.variant_id].some((x) =>
            (x ?? "").toLowerCase().includes(s),
          ),
        )
      : chk;
    return list.slice(0, 50);
  }, [chk, q]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-auto min-h-9 w-64 justify-between py-1.5 text-left font-normal"
          disabled={busy}
        >
          <span className="min-w-0 truncate">
            {current ? (
              <>
                {current.product_title}
                <span className="text-muted-foreground"> · {current.variant_title}</span>
              </>
            ) : (
              <span className="text-muted-foreground">Escolher variante…</span>
            )}
          </span>
          {busy ? (
            <Loader2 className="ml-1 h-4 w-4 shrink-0 animate-spin" />
          ) : (
            <ChevronsUpDown className="ml-1 h-4 w-4 shrink-0 opacity-50" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-96 p-2" align="start">
        <Input
          autoFocus
          placeholder="Buscar no checkout…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="mb-2"
        />
        <div className="max-h-72 overflow-y-auto">
          {results.length === 0 && (
            <p className="p-3 text-sm text-muted-foreground">Nenhuma variante.</p>
          )}
          {results.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                onPick(c.variant_id);
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
            >
              {c.image_url ? (
                <img src={c.image_url} alt="" className="h-7 w-7 rounded object-cover" />
              ) : (
                <div className="h-7 w-7 rounded bg-muted" />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate">{c.product_title}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {c.variant_title} · {money(c.price, currency)}
                </div>
              </div>
              {current?.variant_id === c.variant_id && <Check className="h-4 w-4 text-primary" />}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ScriptTab({ id, published }: { id: string; published: boolean }) {
  const url = mapUrl(id);
  const script = buildScript(url);
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
      toast.success("Script copiado");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto manualmente.");
    }
  }
  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-card p-5 text-sm">
        <h3 className="mb-2 font-semibold">Como instalar</h3>
        <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>Na loja vitrine, duplique o tema atual (backup).</li>
          <li>
            Abra Editar código → <span className="font-mono">Layout/theme.liquid</span>.
          </li>
          <li>
            Cole o script logo antes de <span className="font-mono">&lt;/body&gt;</span>.
          </li>
          <li>Remova qualquer script de redirecionamento anterior.</li>
          <li>Salve.</li>
        </ol>
        <p className="mt-3 text-xs text-muted-foreground">
          URL do mapeamento (JSON público):{" "}
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-primary underline break-all"
          >
            {url}
          </a>
          {!published && " — ainda não publicado; clique em “Publicar mapeamento”."}
        </p>
        <p className="mt-3 text-xs text-muted-foreground">
          O filtro de saída (aviso “Are you sure you want to leave…”) não entra nesta instalação
          manual: ele exige a posição antes de <span className="font-mono">&lt;head&gt;</span> e só
          a instalação automática (aba Lojas Shopify → Reinstalar script) garante a ordem correta.
        </p>
      </div>
      <div className="relative">
        <Button size="sm" onClick={copy} className="absolute right-3 top-3">
          {copied ? <Check className="mr-1 h-4 w-4" /> : <Copy className="mr-1 h-4 w-4" />} Copiar
        </Button>
        <pre className="max-h-[520px] overflow-auto rounded-xl border bg-muted p-4 font-mono text-xs leading-relaxed">
          {script}
        </pre>
      </div>
    </div>
  );
}

function ChecklistTab() {
  const items = [
    "Produtos publicados no canal Online Store nas duas lojas.",
    "Loja sem senha (vitrine e checkout).",
    "“Track quantity” (controlar estoque) desmarcado na vitrine.",
    "Botões de checkout dinâmico desativados na vitrine.",
    "Mesmo pixel instalado nas duas lojas.",
  ];
  return (
    <ul className="space-y-2">
      {items.map((t) => (
        <li key={t} className="flex items-start gap-3 rounded-lg border bg-card p-4 text-sm">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success text-success-foreground">
            <Check className="h-3 w-3" />
          </span>
          {t}
        </li>
      ))}
    </ul>
  );
}

// Edita os domínios da conexão sem apagar casamentos/sincronização. Salva via
// RLS (dono ou admin) e republica o mapping na hora, para a vitrine passar a
// usar o novo destino imediatamente. Motivo principal: apontar o checkout para
// um host que passa na allowlist do shopify.exit_interstitial da Shopify
// (subdomínio do mesmo domínio da vitrine), evitando o aviso de saída.
function EditDomainsDialog({
  connection,
  onSaved,
}: {
  connection: Connection;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [vitrine, setVitrine] = useState(connection.vitrine_domain);
  const [checkout, setCheckout] = useState(connection.checkout_domain);
  const publish = useServerFn(publishMapping);
  const resyncExitFilter = useServerFn(resyncExitFilterFn);
  const save = useMutation({
    mutationFn: async () => {
      const v = cleanDomain(vitrine);
      const c = cleanDomain(checkout);
      if (!isValidShopDomain(v)) throw new Error(`Domínio da vitrine inválido: "${vitrine}"`);
      if (!isValidShopDomain(c)) throw new Error(`Domínio de checkout inválido: "${checkout}"`);
      const { error } = await supabase
        .from("connections")
        .update({ vitrine_domain: v, checkout_domain: c })
        .eq("id", connection.id);
      if (error) throw new Error(error.message);
      const published = await publish({ data: { connection_id: connection.id } });
      // O host autorizado do filtro de saída vem do checkout_domain: mudou o
      // domínio, o snippet do tema precisa ser reescrito com o novo host.
      // Falha aqui não desfaz a troca de domínios — só avisa.
      let exitFilterSynced = false;
      try {
        await resyncExitFilter({ data: { connection_id: connection.id } });
        exitFilterSynced = true;
      } catch {
        exitFilterSynced = false;
      }
      return { ...published, exitFilterSynced };
    },
    onSuccess: (r) => {
      toast.success(
        `Domínios atualizados. Mapeamento republicado com ${r.count} pares.` +
          (r.exitFilterSynced
            ? " Filtro de saída ressincronizado no tema."
            : " Atenção: não foi possível ressincronizar o filtro de saída no tema."),
      );
      setOpen(false);
      onSaved();
    },
    onError: (e: Error) => toast.error(e.message, { duration: 10000 }),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setVitrine(connection.vitrine_domain);
          setCheckout(connection.checkout_domain);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-6 px-2 text-xs">
          <Pencil className="mr-1 h-3 w-3" /> Editar domínios
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar domínios da conexão</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="edit-vitrine-domain">Domínio da vitrine</Label>
            <Input
              id="edit-vitrine-domain"
              value={vitrine}
              onChange={(e) => setVitrine(e.target.value)}
              placeholder="ex.: vitrine123.myshopify.com"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-checkout-domain">Domínio de checkout</Label>
            <Input
              id="edit-checkout-domain"
              value={checkout}
              onChange={(e) => setCheckout(e.target.value)}
              placeholder="ex.: checkout.sualoja.com"
            />
            <p className="text-xs text-muted-foreground">
              Para o checkout sem o aviso de saída da Shopify, use um subdomínio do mesmo domínio da
              vitrine apontando para a loja checkout (ex.: checkout.minhaloja.com). Se o
              checkout for outra loja, clique em Sincronizar em seguida.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Salvar e
            republicar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
