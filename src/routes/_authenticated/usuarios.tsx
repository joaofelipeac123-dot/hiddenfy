import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Ban, Copy, KeyRound, Loader2, Mail, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import {
  createSignupCode,
  deleteUser,
  inviteUser,
  listSignupCodes,
  listUsers,
  revokeSignupCode,
  setUserRole,
  type UserRow,
} from "@/lib/users.functions";
import {
  canChangeRole,
  canDeleteUser,
  isValidEmail,
  ROLE_LABEL,
  signupCodeStatus,
  type Role,
} from "@/lib/users";

export const Route = createFileRoute("/_authenticated/usuarios")({
  // Só administrador. Quem não for cai na lista de conexões.
  beforeLoad: ({ context }) => {
    if (context.role !== "admin") throw redirect({ to: "/conexoes" });
  },
  head: () => ({
    meta: [
      { title: "Usuários · Hiddenfy" },
      { name: "description", content: "Gestão de acessos ao painel." },
    ],
  }),
  component: UsersPage,
});

function fmt(d: string | null) {
  return d ? new Date(d).toLocaleString("pt-BR") : "—";
}

function UsersPage() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const listFn = useServerFn(listUsers);
  const q = useQuery({ queryKey: ["users"], queryFn: () => listFn() });
  const refresh = () => qc.invalidateQueries({ queryKey: ["users"] });
  const adminCount = q.data?.filter((u) => u.role === "admin").length ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Usuários</h1>
        <p className="text-sm text-muted-foreground">
          Convide pessoas por e-mail. Cada usuário vê apenas as próprias conexões; administradores
          veem tudo e gerenciam acessos.
        </p>
      </div>

      <SignupCodesSection />

      <InviteForm onInvited={refresh} />

      {q.isLoading && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
        </div>
      )}
      {q.error && <p className="text-destructive">Erro: {(q.error as Error).message}</p>}
      {q.data && (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-3">E-mail</th>
                <th className="p-3">Papel</th>
                <th className="p-3">Conexões</th>
                <th className="p-3">Último acesso</th>
                <th className="p-3">Criado em</th>
                <th className="p-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((u) => (
                <UserRowView
                  key={u.id}
                  u={u}
                  selfId={user.id}
                  adminCount={adminCount}
                  onChanged={refresh}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Códigos de acesso: o admin gera, entrega ao convidado e ele cria a conta em
// /sign-up. Uso único, validade de 7 dias, revogável.
function SignupCodesSection() {
  const qc = useQueryClient();
  const listFn = useServerFn(listSignupCodes);
  const createFn = useServerFn(createSignupCode);
  const revokeFn = useServerFn(revokeSignupCode);
  const [note, setNote] = useState("");
  const q = useQuery({ queryKey: ["signup-codes"], queryFn: () => listFn() });
  const refresh = () => qc.invalidateQueries({ queryKey: ["signup-codes"] });
  const createM = useMutation({
    mutationFn: () => createFn({ data: { note: note.trim() || undefined } }),
    onSuccess: async (r) => {
      setNote("");
      refresh();
      try {
        await navigator.clipboard.writeText(r.code);
        toast.success(`Código ${r.code} gerado e copiado.`);
      } catch {
        toast.success(`Código ${r.code} gerado.`);
      }
    },
    onError: (e: Error) => toast.error(e.message, { duration: 10000 }),
  });
  const revokeM = useMutation({
    mutationFn: (id: string) => revokeFn({ data: { id } }),
    onSuccess: () => {
      toast.success("Código revogado.");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const copy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Código copiado");
    } catch {
      toast.error("Não foi possível copiar.");
    }
  };
  const statusClass = {
    ativo: "bg-success text-success-foreground",
    usado: "bg-muted text-muted-foreground",
    expirado: "bg-warning text-warning-foreground",
    revogado: "bg-destructive text-destructive-foreground",
  } as const;

  return (
    <section className="space-y-3 rounded-xl border bg-card p-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <KeyRound className="h-4 w-4" /> Códigos de acesso
        </h2>
        <p className="text-sm text-muted-foreground">
          Gere um código, envie ao convidado e ele cria a conta em{" "}
          <span className="font-mono">/sign-up</span>. Cada código vale uma única conta e expira em
          7 dias.
        </p>
      </div>
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          createM.mutate();
        }}
      >
        <div className="min-w-[240px] flex-1 space-y-2">
          <Label htmlFor="code-note">Para quem é (opcional)</Label>
          <Input
            id="code-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ex.: Fulano — loja X"
            maxLength={120}
          />
        </div>
        <Button type="submit" disabled={createM.isPending}>
          {createM.isPending ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <KeyRound className="mr-2 h-4 w-4" />
          )}
          Gerar código
        </Button>
      </form>
      {q.error && <p className="text-sm text-destructive">Erro: {(q.error as Error).message}</p>}
      {q.data && q.data.length > 0 && (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="p-2">Código</th>
                <th className="p-2">Para</th>
                <th className="p-2">Status</th>
                <th className="p-2">Expira</th>
                <th className="p-2">Usado por</th>
                <th className="p-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {q.data.map((c) => {
                const st = signupCodeStatus(c);
                return (
                  <tr key={c.id} className="border-b last:border-0">
                    <td className="p-2 font-mono font-medium">{c.code}</td>
                    <td className="p-2 text-muted-foreground">{c.note ?? "—"}</td>
                    <td className="p-2">
                      <Badge className={`${statusClass[st]} border-0 font-medium capitalize`}>
                        {st}
                      </Badge>
                    </td>
                    <td className="p-2 text-muted-foreground">{fmt(c.expires_at)}</td>
                    <td className="p-2 text-muted-foreground">{c.used_by_email ?? "—"}</td>
                    <td className="p-2">
                      <div className="flex justify-end gap-1">
                        {st === "ativo" && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Copiar ${c.code}`}
                              onClick={() => copy(c.code)}
                            >
                              <Copy className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Revogar ${c.code}`}
                              disabled={revokeM.isPending}
                              onClick={() => revokeM.mutate(c.id)}
                            >
                              <Ban className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function InviteForm({ onInvited }: { onInvited: () => void }) {
  const inviteFn = useServerFn(inviteUser);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("user");
  const m = useMutation({
    mutationFn: () => inviteFn({ data: { email, role } }),
    onSuccess: (r) => {
      toast.success(`Convite enviado para ${r.email}.`);
      setEmail("");
      setRole("user");
      onInvited();
    },
    onError: (e: Error) => toast.error(e.message, { duration: 10000 }),
  });
  return (
    <form
      className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (isValidEmail(email)) m.mutate();
      }}
    >
      <div className="min-w-[240px] flex-1 space-y-2">
        <Label htmlFor="invite-email">E-mail do convidado</Label>
        <Input
          id="invite-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="amigo@exemplo.com"
        />
      </div>
      <div className="space-y-2">
        <Label>Papel</Label>
        <Select value={role} onValueChange={(v) => setRole(v as Role)}>
          <SelectTrigger className="w-44" aria-label="Papel do convidado">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="user">{ROLE_LABEL.user}</SelectItem>
            <SelectItem value="admin">{ROLE_LABEL.admin}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Button type="submit" disabled={m.isPending || !isValidEmail(email)}>
        {m.isPending ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        ) : (
          <Mail className="mr-2 h-4 w-4" />
        )}
        Enviar convite
      </Button>
      <p className="basis-full text-xs text-muted-foreground">
        O convidado recebe um e-mail com um link para definir a senha e entrar.
      </p>
    </form>
  );
}

function UserRowView({
  u,
  selfId,
  adminCount,
  onChanged,
}: {
  u: UserRow;
  selfId: string;
  adminCount: number;
  onChanged: () => void;
}) {
  const roleFn = useServerFn(setUserRole);
  const deleteFn = useServerFn(deleteUser);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const roleM = useMutation({
    mutationFn: (role: Role) => roleFn({ data: { user_id: u.id, role } }),
    onSuccess: () => {
      toast.success("Papel atualizado.");
      onChanged();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const delM = useMutation({
    mutationFn: () => deleteFn({ data: { user_id: u.id } }),
    onSuccess: (r) => {
      toast.success(
        `Usuário removido${r.removedConnections ? ` (${r.removedConnections} conexão(ões) apagada(s))` : ""}.`,
      );
      setConfirmOpen(false);
      onChanged();
    },
    onError: (e: Error) => toast.error(e.message, { duration: 10000 }),
  });
  const roleGuard = canChangeRole({ targetId: u.id, selfId });
  const delGuard = canDeleteUser({ targetId: u.id, selfId, targetRole: u.role, adminCount });
  const isSelf = u.id === selfId;

  return (
    <tr className="border-b last:border-0">
      <td className="p-3">
        <div className="font-medium">{u.email ?? "—"}</div>
        <div className="text-xs text-muted-foreground">
          {isSelf ? "você" : u.confirmed ? "ativo" : "convite pendente"}
        </div>
      </td>
      <td className="p-3">
        {roleGuard.ok ? (
          <Select
            value={u.role}
            onValueChange={(v) => roleM.mutate(v as Role)}
            disabled={roleM.isPending}
          >
            <SelectTrigger className="w-40" aria-label={`Papel de ${u.email ?? u.id}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="user">{ROLE_LABEL.user}</SelectItem>
              <SelectItem value="admin">{ROLE_LABEL.admin}</SelectItem>
            </SelectContent>
          </Select>
        ) : (
          <Badge className="border-0 bg-success font-medium text-success-foreground">
            <ShieldCheck className="mr-1 h-3.5 w-3.5" /> {ROLE_LABEL[u.role]}
          </Badge>
        )}
      </td>
      <td className="p-3 tabular-nums">{u.connections}</td>
      <td className="p-3 text-muted-foreground">{fmt(u.last_sign_in_at)}</td>
      <td className="p-3 text-muted-foreground">{fmt(u.created_at)}</td>
      <td className="p-3">
        <div className="flex justify-end">
          <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                disabled={!delGuard.ok}
                title={delGuard.ok ? "Remover usuário" : delGuard.reason}
                aria-label={`Remover ${u.email ?? u.id}`}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Remover {u.email ?? "este usuário"}?</AlertDialogTitle>
                <AlertDialogDescription>
                  A conta será excluída junto com {u.connections} conexão(ões) dela — variantes,
                  matches, lojas Shopify conectadas e mapeamentos publicados. Esta ação não pode ser
                  desfeita.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={delM.isPending}>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  disabled={delM.isPending}
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={(e) => {
                    e.preventDefault();
                    delM.mutate();
                  }}
                >
                  {delM.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Remover
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </td>
    </tr>
  );
}
