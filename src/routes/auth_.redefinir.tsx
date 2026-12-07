import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Destino dos links de convite (inviteUserByEmail) e de recuperação de senha
// (resetPasswordForEmail). Dois formatos aceitos:
//  1) ?token_hash=...&type=recovery|invite — templates de e-mail do Supabase
//     apontando direto para cá; o token só é consumido quando ESTA página roda
//     (scanners de e-mail não executam JS), evitando o "otp_expired".
//  2) #access_token=... (link padrão) — o client Supabase abre a sessão sozinho.
// Em ambos, com sessão aberta o usuário define a nova senha.
export const Route = createFileRoute("/auth_/redefinir")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Definir senha · Hiddenfy" },
      { name: "description", content: "Defina a senha de acesso ao painel." },
    ],
  }),
  component: SetPasswordPage,
});

function SetPasswordPage() {
  const navigate = useNavigate();
  const [state, setState] = useState<"checking" | "ready" | "no-session">("checking");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let done = false;
    const finish = (hasSession: boolean) => {
      if (done) return;
      done = true;
      setState(hasSession ? "ready" : "no-session");
    };
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === "SIGNED_IN" || event === "PASSWORD_RECOVERY")) finish(true);
    });

    // Erro vindo do Supabase no hash (#error=...&error_description=...).
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    if (hash.get("error")) {
      setLinkError(hash.get("error_description")?.replace(/\+/g, " ") ?? hash.get("error"));
    }

    // Formato 1: token_hash na query → trocamos por sessão aqui.
    const params = new URLSearchParams(window.location.search);
    const tokenHash = params.get("token_hash");
    const type = params.get("type");
    if (
      tokenHash &&
      (type === "recovery" || type === "invite" || type === "magiclink" || type === "email")
    ) {
      supabase.auth.verifyOtp({ token_hash: tokenHash, type }).then(({ data, error }) => {
        if (error) {
          setLinkError(error.message);
          finish(false);
          return;
        }
        finish(!!data.session);
      });
      return () => sub.subscription.unsubscribe();
    }

    // Formato 2: o token do hash pode levar um instante para virar sessão.
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) finish(true);
    });
    const timer = setTimeout(async () => {
      const { data } = await supabase.auth.getSession();
      finish(!!data.session);
    }, 2500);
    return () => {
      clearTimeout(timer);
      sub.subscription.unsubscribe();
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("A senha precisa ter pelo menos 8 caracteres.");
      return;
    }
    if (password !== confirm) {
      setError("As senhas não conferem.");
      return;
    }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (error) {
      setError(error.message);
      return;
    }
    toast.success("Senha definida. Bem-vindo!");
    navigate({ to: "/conexoes", replace: true });
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm space-y-5 rounded-xl border bg-card p-8 shadow-sm">
        <div className="space-y-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <KeyRound className="h-5 w-5" />
          </span>
          <h1 className="text-xl font-semibold">Definir senha</h1>
          <p className="text-sm text-muted-foreground">Painel de vínculo Vitrine → Checkout</p>
        </div>

        {state === "checking" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Validando o link…
          </p>
        )}

        {state === "no-session" && (
          <div className="space-y-3 text-sm">
            <p className="text-destructive">
              Este link é inválido ou expirou. Peça um novo convite ao administrador ou use “Esqueci
              minha senha” na tela de login.
            </p>
            {linkError && <p className="text-xs text-muted-foreground">Detalhe: {linkError}</p>}
            <Button asChild variant="outline" className="w-full">
              <Link to="/auth">Ir para o login</Link>
            </Button>
          </div>
        )}

        {state === "ready" && (
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-password">Nova senha</Label>
              <Input
                id="new-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-password">Confirmar senha</Label>
              <Input
                id="confirm-password"
                type="password"
                required
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Salvar senha e entrar
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
