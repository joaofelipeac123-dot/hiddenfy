// consumeOAuthState (Fase 7 hardening): single-use de verdade — só quem
// efetivamente marcou used_at consome o state.
import { describe, expect, it, vi } from "vitest";

import { consumeOAuthState } from "./oauth.server";

type Row = { connection_id: string; side: string; expires_at: string; used_at: string | null };

// Mock mínimo e encadeável do client Supabase para a tabela oauth_states.
function fakeDb(row: Row | null, consumedRows: Partial<Row>[]) {
  const update = vi.fn();
  const db = {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }),
      }),
      update: (patch: Record<string, unknown>) => {
        update(patch);
        return {
          eq: () => ({
            is: () => ({ select: async () => ({ data: consumedRows, error: null }) }),
          }),
        };
      },
    }),
  };
  return { db: db as unknown as Parameters<typeof consumeOAuthState>[0], update };
}

const future = new Date(Date.now() + 60_000).toISOString();
const valid: Row = { connection_id: "c1", side: "vitrine", expires_at: future, used_at: null };

describe("consumeOAuthState", () => {
  it("consome quando o UPDATE afeta exatamente 1 linha", async () => {
    const { db, update } = fakeDb(valid, [{ connection_id: "c1", side: "vitrine" }]);
    await expect(consumeOAuthState(db, "s1")).resolves.toEqual({
      connectionId: "c1",
      side: "vitrine",
    });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ used_at: expect.any(String) }));
  });

  it("corrida: outro consumidor marcou antes → UPDATE afeta 0 linhas → null", async () => {
    const { db } = fakeDb(valid, []);
    await expect(consumeOAuthState(db, "s1")).resolves.toBeNull();
  });

  it("state inexistente, já usado ou expirado → null sem tentar UPDATE", async () => {
    for (const row of [
      null,
      { ...valid, used_at: new Date().toISOString() },
      { ...valid, expires_at: new Date(Date.now() - 1000).toISOString() },
    ]) {
      const { db, update } = fakeDb(row, [{ connection_id: "c1", side: "vitrine" }]);
      await expect(consumeOAuthState(db, "s1")).resolves.toBeNull();
      expect(update).not.toHaveBeenCalled();
    }
  });
});
