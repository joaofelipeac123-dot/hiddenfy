import { describe, expect, it } from "vitest";

import {
  canChangeRole,
  canDeleteUser,
  generateSignupCode,
  isValidEmail,
  normalizeSignupCode,
  roleFromProfile,
  signupCodeStatus,
} from "./users";

describe("roleFromProfile", () => {
  it("só 'admin' vira admin; resto (inclusive sem profile) é user", () => {
    expect(roleFromProfile({ role: "admin" })).toBe("admin");
    expect(roleFromProfile({ role: "user" })).toBe("user");
    expect(roleFromProfile({ role: "qualquer" })).toBe("user");
    expect(roleFromProfile(null)).toBe("user");
    expect(roleFromProfile(undefined)).toBe("user");
  });
});

describe("isValidEmail", () => {
  it("valida formato básico", () => {
    expect(isValidEmail("amigo@exemplo.com")).toBe(true);
    expect(isValidEmail("  amigo@exemplo.com ")).toBe(true);
    expect(isValidEmail("amigo@exemplo")).toBe(false);
    expect(isValidEmail("amigo exemplo.com")).toBe(false);
    expect(isValidEmail("")).toBe(false);
  });
});

describe("canChangeRole", () => {
  it("não permite alterar o próprio papel", () => {
    expect(canChangeRole({ targetId: "a", selfId: "a" })).toEqual({
      ok: false,
      reason: "Você não pode alterar o próprio papel.",
    });
    expect(canChangeRole({ targetId: "b", selfId: "a" })).toEqual({ ok: true });
  });
});

describe("canDeleteUser", () => {
  it("não remove a si mesmo", () => {
    expect(
      canDeleteUser({ targetId: "a", selfId: "a", targetRole: "user", adminCount: 2 }).ok,
    ).toBe(false);
  });

  it("não remove o último admin", () => {
    const r = canDeleteUser({ targetId: "b", selfId: "a", targetRole: "admin", adminCount: 1 });
    expect(r).toEqual({ ok: false, reason: "Não é possível remover o último administrador." });
  });

  it("remove outro admin quando há mais de um, e usuários comuns sempre", () => {
    expect(
      canDeleteUser({ targetId: "b", selfId: "a", targetRole: "admin", adminCount: 2 }),
    ).toEqual({ ok: true });
    expect(
      canDeleteUser({ targetId: "b", selfId: "a", targetRole: "user", adminCount: 1 }),
    ).toEqual({ ok: true });
  });
});

describe("códigos de acesso", () => {
  it("gera XXXX-XXXX sem caracteres ambíguos", () => {
    for (let i = 0; i < 50; i++) {
      expect(generateSignupCode()).toMatch(
        /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/,
      );
    }
    expect(generateSignupCode(() => 0)).toBe("AAAA-AAAA");
  });

  it("normaliza o que o usuário digita", () => {
    expect(normalizeSignupCode(" k7pm 3xq2 ")).toBe("K7PM-3XQ2");
    expect(normalizeSignupCode("K7PM-3XQ2")).toBe("K7PM-3XQ2");
    expect(normalizeSignupCode("abc")).toBe("ABC");
  });

  it("status: usado > revogado > expirado > ativo", () => {
    const now = Date.parse("2026-10-07T12:00:00Z");
    const future = "2026-10-14T12:00:00Z";
    const past = "2026-10-01T12:00:00Z";
    expect(signupCodeStatus({ used_at: null, revoked_at: null, expires_at: future }, now)).toBe(
      "ativo",
    );
    expect(signupCodeStatus({ used_at: null, revoked_at: null, expires_at: past }, now)).toBe(
      "expirado",
    );
    expect(signupCodeStatus({ used_at: null, revoked_at: past, expires_at: future }, now)).toBe(
      "revogado",
    );
    expect(signupCodeStatus({ used_at: past, revoked_at: past, expires_at: past }, now)).toBe(
      "usado",
    );
  });
});
