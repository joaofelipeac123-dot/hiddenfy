import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { BookOpen, Copy, Eye, EyeOff, ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { saveShopifyCredentials } from "@/lib/shop.functions";
import {
  DEV_DASHBOARD_URL,
  parseShopName,
  requiredScopesFor,
  shopDomainFromName,
  SUGGESTED_APP_NAME,
} from "@/lib/shopify/credentials";
import {
  connectErrorMessage,
  SHOPIFY_SIDES,
  SIDE_LABEL,
  type ShopifySide,
} from "@/lib/shopify/messages";

// O Release do Dev Dashboard exige uma "App URL" mesmo sem redirect/OAuth;
// a Shopify recomenda este placeholder para apps que só usam a Admin API.
const DEFAULT_APP_URL = "https://shopify.dev/apps/default-app-home";

export type CredentialsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connectionId: string;
  initialSide: ShopifySide;
  // Domínios cadastrados na conexão (pré-preenche quando já é .myshopify.com).
  domains: Record<ShopifySide, string>;
  // Preenchimento inicial (ex.: reconectar com outro secret).
  initial?: { shop?: string | undefined; clientId?: string | undefined } | undefined;
  onSaved: (side: ShopifySide) => void;
};

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copiado`);
  } catch {
    toast.error("Não foi possível copiar. Selecione o texto manualmente.");
  }
}

function CopyButton({ text, label }: { text: string; label: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-7 w-7 shrink-0"
      aria-label={`Copiar ${label}`}
      onClick={() => copyText(text, label)}
    >
      <Copy className="h-3.5 w-3.5" />
    </Button>
  );
}

export function ShopifyCredentialsDialog({
  open,
  onOpenChange,
  connectionId,
  initialSide,
  domains,
  initial,
  onSaved,
}: CredentialsDialogProps) {
  const [side, setSide] = useState<ShopifySide>(initialSide);
  const [shopName, setShopName] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);

  const prefillFor = (s: ShopifySide) => {
    const fromInitial = initial?.shop ? parseShopName(initial.shop) : "";
    if (fromInitial) return fromInitial;
    const domain = domains[s];
    return domain.endsWith(".myshopify.com") ? parseShopName(domain) : "";
  };

  // Reinicia o formulário a cada abertura.
  useEffect(() => {
    if (!open) return;
    setSide(initialSide);
    setShopName(prefillFor(initialSide));
    setClientId(initial?.clientId ?? "");
    setClientSecret("");
    setShowSecret(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialSide, initial?.shop, initial?.clientId]);

  const saveFn = useServerFn(saveShopifyCredentials);
  const saveM = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          connection_id: connectionId,
          side,
          shop: shopDomainFromName(shopName),
          client_id: clientId.trim(),
          client_secret: clientSecret.trim(),
        },
      }),
    onSuccess: (r) => {
      toast.success(
        `Loja ${SIDE_LABEL[side]} conectada: ${r.shopDomain}${r.currency ? ` (${r.currency})` : ""}.`,
      );
      if (r.script) {
        if (r.script.installed) {
          toast.success(`Script de redirecionamento instalado no tema “${r.script.themeName}”.`);
        } else {
          toast.error(`Loja conectada, mas o script não foi instalado: ${r.script.error}`, {
            duration: 12000,
          });
        }
      }
      onSaved(side);
      onOpenChange(false);
    },
    onError: (e) => toast.error(connectErrorMessage(e), { duration: 12000 }),
  });

  const scopes = requiredScopesFor(side).join(", ");
  const canSave = !!parseShopName(shopName) && !!clientId.trim() && !!clientSecret.trim();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Adicionar loja</DialogTitle>
          <DialogDescription>
            Conecte a loja Shopify com as credenciais de um app criado pelo próprio lojista.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSave) saveM.mutate();
            }}
          >
            <div className="space-y-2">
              <Label>Tipo</Label>
              <div
                role="radiogroup"
                aria-label="Tipo da loja"
                className="grid grid-cols-2 gap-1 rounded-lg border bg-muted/40 p-1"
              >
                {SHOPIFY_SIDES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={side === s}
                    onClick={() => {
                      setSide(s);
                      if (!shopName) setShopName(prefillFor(s));
                    }}
                    className={`rounded-md px-3 py-2 text-sm font-medium transition ${
                      side === s
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {SIDE_LABEL[s]}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="cred-shop">Domínio Shopify</Label>
              <div className="flex items-center rounded-md border bg-background pr-3 focus-within:ring-1 focus-within:ring-ring">
                <Input
                  id="cred-shop"
                  required
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  onBlur={() => setShopName(parseShopName(shopName))}
                  placeholder="minha-loja"
                  autoComplete="off"
                  className="border-0 shadow-none focus-visible:ring-0"
                />
                <span className="text-sm text-muted-foreground">.myshopify.com</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Cole a URL completa ou só o nome da loja — funciona dos dois jeitos.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="cred-client-id">Client ID</Label>
              <Input
                id="cred-client-id"
                required
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="Cole o Client ID do seu app Shopify"
                autoComplete="off"
                className="font-mono"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="cred-client-secret">Client Secret</Label>
              <div className="relative">
                <Input
                  id="cred-client-secret"
                  required
                  type={showSecret ? "text" : "password"}
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder="Cole o Client Secret do seu app Shopify"
                  autoComplete="off"
                  className="pr-10 font-mono"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
                  aria-label={showSecret ? "Ocultar Client Secret" : "Mostrar Client Secret"}
                  onClick={() => setShowSecret((v) => !v)}
                >
                  {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            <Button type="submit" className="w-full" disabled={!canSave || saveM.isPending}>
              {saveM.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Salvar
            </Button>
            <p className="text-xs text-muted-foreground">
              Ao salvar, a conexão é feita automaticamente com o Client ID e Client Secret — sem
              passos extras. O secret é guardado criptografado e nunca é exibido de novo.
            </p>
          </form>

          <aside className="rounded-xl border bg-muted/30 p-5 text-sm">
            <h3 className="mb-4 flex items-center gap-2 font-semibold">
              <BookOpen className="h-4 w-4" /> Como configurar na Shopify
            </h3>
            <ol className="space-y-5">
              <Step n={1} title="Criar o app no Dev Dashboard da Shopify">
                <p className="text-muted-foreground">
                  Entre com a conta da <strong>organização dona da loja</strong> (o app e a loja
                  precisam estar na mesma organização) e crie um novo app:
                </p>
                <a
                  href={DEV_DASHBOARD_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-primary underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Abrir Dev Dashboard
                </a>
                <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                  <li>
                    Clique em <strong>Create app</strong>.
                  </li>
                  <li className="flex flex-wrap items-center gap-1">
                    Nome do app: <Code>{SUGGESTED_APP_NAME}</Code>
                    <CopyButton text={SUGGESTED_APP_NAME} label="Nome do app" />
                  </li>
                </ol>
              </Step>
              <Step n={2} title="Configurar permissões (escopos)">
                <p className="text-muted-foreground">
                  Vá em <strong>Versions → Release</strong>, em <strong>Access</strong> clique em{" "}
                  <strong>Select scopes</strong> e marque:
                </p>
                <div className="flex items-start gap-1">
                  <Code className="flex-1 break-all">{scopes}</Code>
                  <CopyButton text={scopes} label="Escopos" />
                </div>
                <p className="text-xs text-muted-foreground">
                  {side === "vitrine"
                    ? "Produtos: ler o catálogo (título, preço, variantes). Temas: instalar o script de redirecionamento."
                    : "Produtos: ler o catálogo (título, preço, variantes)."}
                </p>
                <p className="text-xs text-muted-foreground">
                  Na mesma tela, em <strong>App URL</strong> cole (campo obrigatório, mas não usado
                  por este fluxo):
                </p>
                <div className="flex items-start gap-1">
                  <Code className="flex-1 break-all">{DEFAULT_APP_URL}</Code>
                  <CopyButton text={DEFAULT_APP_URL} label="App URL" />
                </div>
                <p className="text-xs text-muted-foreground">
                  <strong>Redirect URLs</strong> pode ficar vazio (se o formulário exigir, use{" "}
                  <Code>http://localhost/</Code>). Desative{" "}
                  <strong>Embed app in Shopify admin</strong> se a opção aparecer. Clique em{" "}
                  <strong>Release</strong>.
                </p>
              </Step>
              <Step n={3} title="Instalar e copiar credenciais">
                <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                  <li>
                    Em <strong>Home</strong>, clique em <strong>Install app</strong>, escolha a loja{" "}
                    <Code>{shopDomainFromName(shopName) || "minha-loja.myshopify.com"}</Code> e
                    confirme em <strong>Install</strong>.
                  </li>
                  <li>
                    Em <strong>Settings</strong>, copie o <strong>Client ID</strong> e cole no campo
                    “Client ID” ao lado.
                  </li>
                  <li>
                    Revele (ícone de olho) e copie o <strong>Client secret</strong>; cole no campo
                    “Client Secret”.
                  </li>
                  <li>
                    Clique em <strong>Salvar</strong> — a conexão é feita automaticamente.
                  </li>
                </ol>
              </Step>
              {side === "vitrine" && (
                <Step n={4} title="Script de redirecionamento no tema">
                  <p className="text-muted-foreground">
                    Ao salvar, o painel instala o <strong>script de redirecionamento</strong> no
                    tema publicado da vitrine automaticamente, sem editar código. Se você trocar de
                    tema depois, volte ao painel e clique em <strong>Reinstalar script</strong>.
                  </p>
                </Step>
              )}
            </ol>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <h4 className="font-semibold">{title}</h4>
        {children}
      </div>
    </li>
  );
}

function Code({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <code
      className={`rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground ${className}`}
    >
      {children}
    </code>
  );
}
