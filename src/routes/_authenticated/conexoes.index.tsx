import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { Loader2, Plus, ArrowRight, Store, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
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
import { cleanDomain, computeStats, loadConnectionData, type Connection } from "@/lib/data";
import { parseShopifyReturnSearch, useShopifyOAuthReturn } from "@/hooks/use-shopify-oauth-return";

export const Route = createFileRoute("/_authenticated/conexoes/")({
  // Erros do callback OAuth antes de identificar a conexão (?shopify_error=).
  validateSearch: parseShopifyReturnSearch,
  head: () => ({
    meta: [
      { title: "Conexões · Hiddenfy" },
      { name: "description", content: "Lista de conexões entre lojas vitrine e checkout." },
      { property: "og:title", content: "Conexões · Hiddenfy" },
      { property: "og:description", content: "Lista de conexões entre lojas vitrine e checkout." },
    ],
  }),
  component: ConnectionsPage,
});

function fmtDate(d: string | null) {
  return d ? new Date(d).toLocaleString("pt-BR") : "Nunca";
}

function ConnectionsPage() {
  const { role } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const clearSearch = useCallback(() => navigate({ search: {}, replace: true }), [navigate]);
  useShopifyOAuthReturn(search, clearSearch);
  const q = useQuery({
    queryKey: ["connections"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("connections")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return data;
    },
  });
  // Admin enxerga conexões de todos; mostra o dono em cada card.
  const owners = useQuery({
    queryKey: ["profiles"],
    enabled: role === "admin",
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("id, email");
      if (error) throw new Error(error.message);
      return new Map(data.map((p) => [p.id, p.email ?? p.id]));
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Conexões</h1>
          <p className="text-sm text-muted-foreground">
            Cada conexão liga uma loja vitrine a uma loja checkout.
          </p>
        </div>
        <NewConnectionDialog />
      </div>
      {q.isLoading && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
        </div>
      )}
      {q.error && (
        <p className="text-destructive">Erro ao carregar: {(q.error as Error).message}</p>
      )}
      {q.data?.length === 0 && (
        <div className="rounded-xl border border-dashed p-12 text-center text-muted-foreground">
          Nenhuma conexão ainda. Crie a primeira.
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {q.data?.map((c) => (
          <ConnectionCard
            key={c.id}
            c={c}
            ownerEmail={role === "admin" ? (owners.data?.get(c.owner_id) ?? null) : null}
          />
        ))}
      </div>
    </div>
  );
}

function ConnectionCard({ c, ownerEmail }: { c: Connection; ownerEmail: string | null }) {
  const stats = useQuery({
    queryKey: ["connection-data", c.id],
    queryFn: () => loadConnectionData(c.id),
    select: (d) =>
      computeStats(d.vit, d.chk, d.matches, {
        vitrine: c.vitrine_currency,
        checkout: c.checkout_currency,
      }),
  });
  const s = stats.data;
  return (
    <div className="relative">
      <DeleteConnectionButton c={c} />
      <Link
        to="/conexoes/$id"
        params={{ id: c.id }}
        className="group block rounded-xl border bg-card p-5 pr-14 transition hover:border-primary/50 hover:shadow-sm"
      >
        <div className="flex items-start justify-between">
          <div className="space-y-1.5">
            <h2 className="font-semibold">{c.name}</h2>
            {ownerEmail && <p className="text-xs text-muted-foreground">Dono: {ownerEmail}</p>}
            <p className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
              <Store className="h-3.5 w-3.5" />
              {c.vitrine_domain}
            </p>
            <p className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
              <ShoppingCart className="h-3.5 w-3.5" />
              {c.checkout_domain}
            </p>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" />
        </div>
        <div className="mt-4 grid grid-cols-4 gap-2 text-center">
          <Stat label="Vitrine" value={s?.total} />
          <Stat label="Casadas" value={s?.matched} tone="success" />
          <Stat label="Sem par" value={s?.unmatched} />
          <Stat
            label="Preço dif."
            value={s?.priceDiff}
            tone={s?.priceDiff ? "warning" : undefined}
          />
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Última sincronização: {fmtDate(c.last_sync_at)}
        </p>
      </Link>
    </div>
  );
}

// Exclui a conexão (variantes, matches e lojas Shopify vão em cascata) e o
// JSON publicado no bucket. O script já instalado no tema da vitrine NÃO é
// removido — a URL do mapa passa a responder 404 e o script cai no checkout nativo.
function DeleteConnectionButton({ c }: { c: Connection }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const m = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("connections").delete().eq("id", c.id);
      if (error) throw new Error(error.message);
      // Arquivo pode não existir (nunca publicado) — erro aqui não é fatal.
      await supabase.storage.from("mappings").remove([`mapping_${c.id}.json`]);
    },
    onSuccess: () => {
      toast.success(`Conexão “${c.name}” excluída.`);
      qc.removeQueries({ queryKey: ["connection", c.id] });
      qc.removeQueries({ queryKey: ["connection-data", c.id] });
      qc.removeQueries({ queryKey: ["shopify-status", c.id] });
      qc.invalidateQueries({ queryKey: ["connections"] });
      setOpen(false);
    },
    onError: (e: Error) => toast.error(e.message, { duration: 10000 }),
  });
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="absolute right-3 top-3 z-10 text-muted-foreground hover:text-destructive"
          aria-label={`Excluir conexão ${c.name}`}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Excluir conexão “{c.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            Serão apagados as variantes sincronizadas, os matches (automáticos e manuais), as lojas
            Shopify conectadas a ela e o mapeamento publicado. Se o script de redirecionamento
            estiver instalado no tema da vitrine, remova-o antes pelo painel da conexão — depois da
            exclusão ele passa a enviar os clientes ao checkout nativo. Esta ação não pode ser
            desfeita.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={m.isPending}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={m.isPending}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={(e) => {
              e.preventDefault();
              m.mutate();
            }}
          >
            {m.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Excluir
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value?: number | undefined;
  tone?: "success" | "warning" | undefined;
}) {
  const cls =
    tone === "success"
      ? "bg-success text-success-foreground"
      : tone === "warning"
        ? "bg-warning text-warning-foreground"
        : "bg-muted";
  return (
    <div className={`rounded-md px-2 py-2 ${cls}`}>
      <div className="text-lg font-semibold tabular-nums">{value ?? "…"}</div>
      <div className="text-[11px] opacity-80">{label}</div>
    </div>
  );
}

function NewConnectionDialog() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [vit, setVit] = useState("");
  const [chk, setChk] = useState("");
  const m = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("connections").insert({
        name: name.trim(),
        vitrine_domain: cleanDomain(vit),
        checkout_domain: cleanDomain(chk),
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Conexão criada");
      qc.invalidateQueries({ queryKey: ["connections"] });
      setOpen(false);
      setName("");
      setVit("");
      setChk("");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-1 h-4 w-4" /> Nova conexão
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nova conexão</DialogTitle>
        </DialogHeader>
        <form
          id="new-conn"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <div className="space-y-2">
            <Label>Nome</Label>
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Loja principal"
            />
          </div>
          <div className="space-y-2">
            <Label>Domínio da vitrine</Label>
            <Input
              required
              value={vit}
              onChange={(e) => setVit(e.target.value)}
              placeholder="minhavitrine.com.br"
            />
          </div>
          <div className="space-y-2">
            <Label>Domínio do checkout</Label>
            <Input
              required
              value={chk}
              onChange={(e) => setChk(e.target.value)}
              placeholder="meucheckout.myshopify.com"
            />
          </div>
        </form>
        <DialogFooter>
          <Button type="submit" form="new-conn" disabled={m.isPending}>
            {m.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Criar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
