import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { changePassword } from "@/lib/users.functions";
import { ROLE_LABEL } from "@/lib/users";

// Minha conta: trocar a senha sem depender de e-mail.
export const Route = createFileRoute("/_authenticated/conta")({
  head: () => ({
    meta: [
      { title: "Minha conta · Hiddenfy" },
      { name: "description", content: "Dados da conta e troca de senha." },
    ],
  }),
  component: AccountPage,
});

function AccountPage() {
  const { user, role } = Route.useRouteContext();
  const changeFn = useServerFn(changePassword);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => changeFn({ data: { password } }),
    onSuccess: () => {
      toast.success("Senha alterada.");
      setPassword("");
      setConfirm("");
    },
    onError: (e: Error) => setError(e.message),
  });

  return (
    <div className="max-w-md space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Minha conta</h1>
        <p className="mt-1 text-sm text-muted-foreground">{user.email}</p>
        <Badge className="mt-2 border-0 bg-muted text-muted-foreground">{ROLE_LABEL[role]}</Badge>
      </div>
      <form
        className="space-y-4 rounded-xl border bg-card p-5"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          if (password.length < 8) return setError("A senha precisa ter pelo menos 8 caracteres.");
          if (password !== confirm) return setError("As senhas não conferem.");
          m.mutate();
        }}
      >
        <h2 className="font-semibold">Alterar senha</h2>
        <div className="space-y-2">
          <Label htmlFor="pw-new">Nova senha</Label>
          <Input
            id="pw-new"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="pw-confirm">Confirmar nova senha</Label>
          <Input
            id="pw-confirm"
            type="password"
            required
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={m.isPending}>
          {m.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Salvar nova senha
        </Button>
      </form>
    </div>
  );
}
