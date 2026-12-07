import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import {
  canChangeRole,
  canDeleteUser,
  generateSignupCode,
  isValidEmail,
  normalizeSignupCode,
  SIGNUP_CODE_TTL_HOURS,
  type Role,
} from "./users";

type DB = SupabaseClient<Database>;

// Fase 7: gestão de usuários — exclusiva do administrador. O papel é lido
// pelo client do próprio usuário (RLS: profiles self), nunca confiado ao input.
async function requireAdmin(db: DB, userId: string): Promise<void> {
  const { data, error } = await db.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  if (data?.role !== "admin") throw new Error("Acesso restrito ao administrador.");
}

// Base dos links de convite/recuperação: APP_URL (produção) ou a origem da
// requisição atual (dev). Precisa estar na allowlist de Redirect URLs do Supabase Auth.
async function redirectBase(): Promise<string> {
  const env = process.env["APP_URL"];
  if (env) return env.replace(/\/+$/, "");
  const { getRequest } = await import("@tanstack/react-start/server");
  return new URL(getRequest().url).origin;
}

const roleSchema = z.enum(["admin", "user"]);

export type UserRow = {
  id: string;
  email: string | null;
  role: Role;
  created_at: string;
  last_sign_in_at: string | null;
  confirmed: boolean;
  connections: number;
};

export const listUsers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<UserRow[]> => {
    await requireAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: profiles, error }, { data: authData, error: authError }, { data: conns }] =
      await Promise.all([
        supabaseAdmin.from("profiles").select("*").order("created_at"),
        supabaseAdmin.auth.admin.listUsers({ perPage: 1000 }),
        supabaseAdmin.from("connections").select("owner_id"),
      ]);
    if (error) throw new Error(error.message);
    if (authError) throw new Error(authError.message);
    const byId = new Map(authData.users.map((u) => [u.id, u]));
    const count = new Map<string, number>();
    for (const c of conns ?? []) count.set(c.owner_id, (count.get(c.owner_id) ?? 0) + 1);
    return (profiles ?? []).map((p) => {
      const u = byId.get(p.id);
      return {
        id: p.id,
        email: p.email ?? u?.email ?? null,
        role: p.role === "admin" ? "admin" : "user",
        created_at: p.created_at,
        last_sign_in_at: u?.last_sign_in_at ?? null,
        confirmed: !!u?.email_confirmed_at,
        connections: count.get(p.id) ?? 0,
      };
    });
  });

// Convite por e-mail: a Shopify-like "sem cadastro aberto" — só o admin cria
// contas. O convidado recebe o link e define a senha em /auth/redefinir.
export const inviteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ email: z.string().trim().min(3), role: roleSchema.default("user") }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    if (!isValidEmail(data.email)) throw new Error("E-mail inválido.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const email = data.email.trim().toLowerCase();
    const { data: invited, error } = await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${await redirectBase()}/auth/redefinir`,
    });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) {
        throw new Error("Já existe um usuário com este e-mail.");
      }
      throw new Error(`Não foi possível enviar o convite: ${error.message}`);
    }
    // O trigger cria o profile; o upsert garante o papel escolhido.
    const { error: profileError } = await supabaseAdmin
      .from("profiles")
      .upsert({ id: invited.user.id, email, role: data.role }, { onConflict: "id" });
    if (profileError) throw new Error(profileError.message);
    return { id: invited.user.id, email, role: data.role };
  });

export const setUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ user_id: z.string().uuid(), role: roleSchema }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const guard = canChangeRole({ targetId: data.user_id, selfId: context.userId });
    if (!guard.ok) throw new Error(guard.reason);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("profiles")
      .update({ role: data.role })
      .eq("id", data.user_id);
    if (error) throw new Error(error.message);
    return { id: data.user_id, role: data.role };
  });

// Remove a conta: conexões do usuário vão em cascata (e, com elas, variantes,
// matches e lojas Shopify); os JSONs publicados são apagados do bucket.
export const deleteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ user_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: target, error }, { count: adminCount, error: countError }] = await Promise.all([
      supabaseAdmin.from("profiles").select("role").eq("id", data.user_id).maybeSingle(),
      supabaseAdmin
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "admin"),
    ]);
    if (error) throw new Error(error.message);
    if (countError) throw new Error(countError.message);
    if (!target) throw new Error("Usuário não encontrado.");
    const guard = canDeleteUser({
      targetId: data.user_id,
      selfId: context.userId,
      targetRole: target.role === "admin" ? "admin" : "user",
      adminCount: adminCount ?? 0,
    });
    if (!guard.ok) throw new Error(guard.reason);

    const { data: conns } = await supabaseAdmin
      .from("connections")
      .select("id")
      .eq("owner_id", data.user_id);
    if (conns && conns.length > 0) {
      await supabaseAdmin.storage.from("mappings").remove(conns.map((c) => `mapping_${c.id}.json`));
    }
    const { error: delError } = await supabaseAdmin.auth.admin.deleteUser(data.user_id);
    if (delError) throw new Error(delError.message);
    return { id: data.user_id, removedConnections: conns?.length ?? 0 };
  });

// --- Códigos de acesso (admin) -------------------------------------------
export type SignupCodeRow = Database["public"]["Tables"]["signup_codes"]["Row"] & {
  used_by_email: string | null;
};

export const listSignupCodes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SignupCodeRow[]> => {
    await requireAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data: codes, error }, { data: profiles }] = await Promise.all([
      supabaseAdmin.from("signup_codes").select("*").order("created_at", { ascending: false }),
      supabaseAdmin.from("profiles").select("id, email"),
    ]);
    if (error) throw new Error(error.message);
    const email = new Map((profiles ?? []).map((p) => [p.id, p.email]));
    return (codes ?? []).map((c) => ({
      ...c,
      used_by_email: c.used_by ? (email.get(c.used_by) ?? null) : null,
    }));
  });

export const createSignupCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ note: z.string().trim().max(120).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Colisão é improvável (31^8); ainda assim, tenta de novo se a UNIQUE reclamar.
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = generateSignupCode();
      const { data: row, error } = await supabaseAdmin
        .from("signup_codes")
        .insert({
          code,
          note: data.note || null,
          created_by: context.userId,
          expires_at: new Date(Date.now() + SIGNUP_CODE_TTL_HOURS * 3_600_000).toISOString(),
        })
        .select("*")
        .single();
      if (!error) return row;
      if (!/duplicate|unique/i.test(error.message)) throw new Error(error.message);
    }
    throw new Error("Não foi possível gerar um código único. Tente de novo.");
  });

export const revokeSignupCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("signup_codes")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", data.id)
      .is("used_at", null);
    if (error) throw new Error(error.message);
    return { id: data.id };
  });

// --- Cadastro público (/sign-up) ----------------------------------------
// Exige um código de acesso ativo (gerado pelo admin). O código é consumido
// atomicamente (UPDATE ... WHERE used_at IS NULL) antes de criar a conta; se
// a criação falhar, o código é devolvido. A conta nasce confirmada (sem
// e-mail/SMTP) e o perfil 'user' vem do trigger.
export const signUp = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        email: z.string().trim().min(3),
        password: z.string().min(8, "A senha precisa ter pelo menos 8 caracteres."),
        code: z.string().trim().min(1, "Informe o código de acesso."),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    if (!isValidEmail(data.email)) throw new Error("E-mail inválido.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const code = normalizeSignupCode(data.code);
    const email = data.email.trim().toLowerCase();

    const { data: consumed, error: codeError } = await supabaseAdmin
      .from("signup_codes")
      .update({ used_at: new Date().toISOString() })
      .eq("code", code)
      .is("used_at", null)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .select("id");
    if (codeError) throw new Error(codeError.message);
    const codeRow = consumed?.[0];
    if (!codeRow) throw new Error("Código de acesso inválido, expirado ou já utilizado.");

    const release = () =>
      supabaseAdmin.from("signup_codes").update({ used_at: null }).eq("id", codeRow.id);

    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email,
      password: data.password,
      email_confirm: true,
    });
    if (error) {
      await release();
      if (/already|registered|exists/i.test(error.message)) {
        throw new Error("Já existe uma conta com este e-mail. Use “Entrar”.");
      }
      throw new Error(`Não foi possível criar a conta: ${error.message}`);
    }
    await supabaseAdmin
      .from("signup_codes")
      .update({ used_by: created.user.id })
      .eq("id", codeRow.id);
    return { id: created.user.id, email };
  });

// Troca de senha do usuário logado (não depende de e-mail).
export const changePassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({ password: z.string().min(8, "A senha precisa ter pelo menos 8 caracteres.") })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.updateUserById(context.userId, {
      password: data.password,
    });
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
