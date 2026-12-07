import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Link2, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Entrar · Hiddenfy" },
      { name: "description", content: "Acesso ao painel de vínculo de variantes." },
      { property: "og:title", content: "Entrar · Hiddenfy" },
      { property: "og:description", content: "Acesso ao painel de vínculo de variantes." },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"login" | "reset">("login");
  const [info, setInfo] = useState<string | null>(null);

  async function onReset(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setInfo(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/redefinir`,
    });
    setLoading(false);
    if (error) {
      setError(error.message);
      return;
    }
    setInfo("Se este e-mail tiver conta, enviamos um link para redefinir a senha.");
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) {
      setError(
        error.message === "Invalid login credentials"
          ? "E-mail ou senha incorretos."
          : error.message,
      );
      return;
    }
    navigate({ to: "/conexoes" });
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <form
        onSubmit={mode === "login" ? onSubmit : onReset}
        className="w-full max-w-sm space-y-5 rounded-xl border bg-card p-8 shadow-sm"
      >
        <div className="space-y-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Link2 className="h-5 w-5" />
          </span>
          <h1 className="text-xl font-semibold">
            {mode === "login" ? "Entrar" : "Redefinir senha"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {mode === "login"
              ? "Painel de vínculo Vitrine → Checkout"
              : "Informe o e-mail da sua conta para receber o link."}
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">E-mail</Label>
          <Input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        {mode === "login" && (
          <div className="space-y-2">
            <Label htmlFor="password">Senha</Label>
            <Input
              id="password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {info && <p className="text-sm text-success-foreground">{info}</p>}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{" "}
          {mode === "login" ? "Entrar" : "Enviar link"}
        </Button>
        <button
          type="button"
          className="w-full text-center text-xs text-muted-foreground hover:text-foreground"
          onClick={() => {
            setMode(mode === "login" ? "reset" : "login");
            setError(null);
            setInfo(null);
          }}
        >
          {mode === "login" ? "Esqueci minha senha" : "Voltar para o login"}
        </button>
        {mode === "login" && (
          <p className="text-center text-xs text-muted-foreground">
            Não tem conta?{" "}
            <Link to="/sign-up" className="text-primary underline">
              Criar conta
            </Link>
          </p>
        )}
      </form>
    </div>
  );
}
