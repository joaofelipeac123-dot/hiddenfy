// Client-safe: regras de papéis (admin/user) usadas na UI e nas server functions.
export type Role = "admin" | "user";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Administrador",
  user: "Usuário",
};

export function roleFromProfile(profile: { role?: string | null } | null | undefined): Role {
  return profile?.role === "admin" ? "admin" : "user";
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export type Guard = { ok: true } | { ok: false; reason: string };

// Ninguém altera o próprio papel (evita o admin se rebaixar sem querer).
export function canChangeRole(p: { targetId: string; selfId: string }): Guard {
  if (p.targetId === p.selfId)
    return { ok: false, reason: "Você não pode alterar o próprio papel." };
  return { ok: true };
}

// Não remover a si mesmo nem o último administrador.
export function canDeleteUser(p: {
  targetId: string;
  selfId: string;
  targetRole: Role;
  adminCount: number;
}): Guard {
  if (p.targetId === p.selfId)
    return { ok: false, reason: "Você não pode remover a própria conta." };
  if (p.targetRole === "admin" && p.adminCount <= 1) {
    return { ok: false, reason: "Não é possível remover o último administrador." };
  }
  return { ok: true };
}

// --- Códigos de acesso ao cadastro ---------------------------------------
// Alfabeto sem caracteres ambíguos (0/O, 1/I/L). Formato: XXXX-XXXX.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const SIGNUP_CODE_TTL_HOURS = 24 * 7;

export function generateSignupCode(random: (max: number) => number = defaultRandom): string {
  let out = "";
  for (let i = 0; i < 8; i++) {
    if (i === 4) out += "-";
    out += CODE_ALPHABET[random(CODE_ALPHABET.length)]!;
  }
  return out;
}

function defaultRandom(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0]! % max;
}

// Aceita "k7pm3xq2", "K7PM-3XQ2", " k7pm 3xq2 " → "K7PM-3XQ2".
export function normalizeSignupCode(input: string): string {
  const clean = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

export type SignupCodeStatus = "ativo" | "usado" | "expirado" | "revogado";

export function signupCodeStatus(
  row: { used_at: string | null; revoked_at: string | null; expires_at: string },
  nowMs: number = Date.now(),
): SignupCodeStatus {
  if (row.used_at) return "usado";
  if (row.revoked_at) return "revogado";
  if (Date.parse(row.expires_at) <= nowMs) return "expirado";
  return "ativo";
}
