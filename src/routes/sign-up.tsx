import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signUp } from "@/lib/users.functions";
import { isValidEmail, normalizeSignupCode } from "@/lib/users";

// Cadastro com código de acesso (gerado pelo admin, uso único): cria a conta
// já confirmada (sem e-mail) e entra.
export const Route = createFileRoute("/sign-up")({
  head: () => ({
    meta: [
      { title: "Criar conta · Hiddenfy" },
      { name: "description", content: "Crie sua conta no painel de vínculo Vitrine → Checkout." },
    ],
  }),
  component: SignUpPage,
});

function SignUpPage() {
  const navigate = useNavigate();
  const signUpFn = useServerFn(signUp);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isValidEmail(email)) return setError("E-mail inválido.");
    if (password.length < 8) return setError("A senha precisa ter pelo menos 8 caracteres.");
    if (password !== confirm) return setError("As senhas não conferem.");
    if (!code.trim()) return setError("Informe o código de acesso.");
    setLoading(true);
    try {
      await signUpFn({ data: { email, password, code: normalizeSignupCode(code) } });
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) throw new Error(signInError.message);
      toast.success("Conta criada. Bem-vindo!");
      navigate({ to: "/conexoes", replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-sm space-y-5 rounded-xl border bg-card p-8 shadow-sm"
      >
        <div className="space-y-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <UserPlus className="h-5 w-5" />
          </span>
          <h1 className="text-xl font-semibold">Criar conta</h1>
          <p className="text-sm text-muted-foreground">Painel de vínculo Vitrine → Checkout</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="su-email">E-mail</Label>
          <Input
            id="su-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="su-password">Senha</Label>
          <Input
            id="su-password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="su-confirm">Confirmar senha</Label>
          <Input
            id="su-confirm"
            type="password"
            required
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="su-code">Código de acesso</Label>
          <Input
            id="su-code"
            required
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            onBlur={() => setCode(normalizeSignupCode(code))}
            placeholder="XXXX-XXXX (fornecido pelo administrador)"
            className="font-mono uppercase"
          />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={loading}>
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Criar conta
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Já tem conta?{" "}
          <Link to="/auth" className="text-primary underline">
            Entrar
          </Link>
        </p>
      </form>
    </div>
  );
}
