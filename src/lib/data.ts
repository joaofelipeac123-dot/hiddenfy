import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

export type Connection = Database["public"]["Tables"]["connections"]["Row"];
export type Variant = Database["public"]["Tables"]["variants"]["Row"];
export type Match = Database["public"]["Tables"]["matches"]["Row"];

export async function fetchAll<T>(
  build: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export function cleanDomain(input: string) {
  return input
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

export function mapUrl(connectionId: string) {
  // URL pública do objeto no bucket "mappings" do Storage (leitura pública).
  const base = import.meta.env["VITE_SUPABASE_URL"];
  if (!base) throw new Error("VITE_SUPABASE_URL não configurada.");
  return `${base.replace(/\/+$/, "")}/storage/v1/object/public/mappings/mapping_${connectionId}.json`;
}

// Compara preços SEM conversão cambial.
// - mesmas moedas (ou moeda ausente): tolerância de centavo, como sempre;
// - moedas diferentes: "incomparable" — nunca conta como diferença de preço.
export type PriceComparison = "equal" | "different" | "incomparable";

export function comparePrices(
  a: number | null,
  b: number | null,
  currencyA?: string | null,
  currencyB?: string | null,
): PriceComparison {
  const ca = currencyA?.trim().toUpperCase() || null;
  const cb = currencyB?.trim().toUpperCase() || null;
  if (ca && cb && ca !== cb) return "incomparable";
  if (a == null || b == null) return "equal";
  return Math.abs(Number(a) - Number(b)) < 0.005 ? "equal" : "different";
}

// Compat: sem moedas ou moedas iguais → igualdade numérica (comportamento
// original preservado). Moedas diferentes → true (não é "diferença de preço").
export function samePrice(
  a: number | null,
  b: number | null,
  currencyA?: string | null,
  currencyB?: string | null,
) {
  return comparePrices(a, b, currencyA, currencyB) !== "different";
}

export async function loadConnectionData(id: string) {
  const [vit, chk, matches] = await Promise.all([
    fetchAll<Variant>((f, t) =>
      supabase
        .from("variants")
        .select("*")
        .eq("connection_id", id)
        .eq("side", "vitrine")
        .order("product_title")
        .order("id")
        .range(f, t),
    ),
    fetchAll<Variant>((f, t) =>
      supabase
        .from("variants")
        .select("*")
        .eq("connection_id", id)
        .eq("side", "checkout")
        .order("product_title")
        .order("id")
        .range(f, t),
    ),
    fetchAll<Match>((f, t) =>
      supabase.from("matches").select("*").eq("connection_id", id).order("id").range(f, t),
    ),
  ]);
  return { vit, chk, matches };
}

export type ConnectionCurrencies = {
  vitrine?: string | null | undefined;
  checkout?: string | null | undefined;
};

export function computeStats(
  vit: Variant[],
  chk: Variant[],
  matches: Match[],
  currencies?: ConnectionCurrencies,
) {
  const chkById = new Map(chk.map((c) => [c.variant_id, c]));
  const mById = new Map(matches.map((m) => [m.vitrine_variant_id, m]));
  let matched = 0,
    unmatched = 0,
    priceDiff = 0,
    incomparable = 0;
  for (const v of vit) {
    const m = mById.get(v.variant_id);
    if (!m) {
      unmatched++;
      continue;
    }
    matched++;
    const c = chkById.get(m.checkout_variant_id);
    if (!c) continue;
    const cmp = comparePrices(v.price, c.price, currencies?.vitrine, currencies?.checkout);
    if (cmp === "different") priceDiff++;
    else if (cmp === "incomparable") incomparable++;
  }
  // incomparable: pares em moedas distintas (sem FX) — identificável na UI.
  return { total: vit.length, matched, unmatched, priceDiff, incomparable };
}

// Formata o valor na moeda da loja (sem conversão). Moeda ausente → BRL
// (compat com conexões antigas do fallback /products.json).
export function money(n: number | null, currency?: string | null): string {
  if (n == null) return "—";
  const code = currency?.trim().toUpperCase() || "BRL";
  try {
    return Number(n).toLocaleString("pt-BR", { style: "currency", currency: code });
  } catch {
    // Código ISO inválido: formata o número e mostra o código ao lado.
    return `${Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${code}`;
  }
}

// Compat: formata sempre em BRL (uso existente preservado).
export const brl = (n: number | null) => money(n, "BRL");
