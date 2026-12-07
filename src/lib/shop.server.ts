import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

import { shopUrl } from "./domains";

type DB = SupabaseClient<Database>;

export function normalize(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export async function fetchAllRows<T>(
  build: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await build(from, from + size - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < size) break;
  }
  return out;
}

export type ShopifyVariant = {
  id: number;
  title: string;
  option1: string | null;
  option2: string | null;
  option3: string | null;
  sku: string | null;
  price: string;
  featured_image?: { src: string } | null;
};
export type ShopifyProduct = {
  id: number;
  title: string;
  handle: string;
  variants: ShopifyVariant[];
  images?: { src: string }[];
};

async function fetchStoreProducts(domain: string, label: string): Promise<ShopifyProduct[]> {
  const all: ShopifyProduct[] = [];
  for (let page = 1; page <= 200; page++) {
    const url = `https://${domain}/products.json?limit=250&page=${page}`;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (HiddenfyDashboard)" },
        redirect: "follow",
      });
    } catch {
      throw new Error(`Loja ${label} (${domain}): não foi possível conectar ao domínio.`);
    }
    if (res.url.includes("/password")) {
      throw new Error(
        `Loja ${label} (${domain}): a loja está protegida por senha. Remova a senha da loja.`,
      );
    }
    if (!res.ok) {
      throw new Error(`Loja ${label} (${domain}): o domínio respondeu com erro ${res.status}.`);
    }
    const text = await res.text();
    let json: { products?: ShopifyProduct[] };
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(
        `Loja ${label} (${domain}): a resposta não é uma loja Shopify válida (possível página de senha).`,
      );
    }
    if (!Array.isArray(json.products)) {
      throw new Error(`Loja ${label} (${domain}): resposta inesperada de /products.json.`);
    }
    all.push(...json.products);
    if (json.products.length < 250) break;
  }
  return all;
}

// Persista produtos no modelo `variants` (upsert + remoção de obsoletas).
// Compartilhado pelo caminho Shopify (GraphQL) e pelo fallback /products.json.
export async function persistShopifyProducts(
  db: DB,
  connectionId: string,
  side: "vitrine" | "checkout",
  products: ShopifyProduct[],
): Promise<number> {
  const now = new Date().toISOString();
  const rows: Database["public"]["Tables"]["variants"]["Insert"][] = [];
  for (const p of products) {
    for (const v of p.variants ?? []) {
      rows.push({
        connection_id: connectionId,
        side,
        product_id: String(p.id),
        product_title: p.title,
        product_handle: p.handle,
        variant_id: String(v.id),
        variant_title: v.title,
        option1: v.option1,
        option2: v.option2,
        option3: v.option3,
        sku: v.sku,
        price: v.price != null ? Number(v.price) : null,
        image_url: v.featured_image?.src ?? p.images?.[0]?.src ?? null,
        synced_at: now,
      });
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db
      .from("variants")
      .upsert(rows.slice(i, i + 500), { onConflict: "connection_id,side,variant_id" });
    if (error) throw new Error(`Erro ao gravar variantes (${side}): ${error.message}`);
  }
  const { error: delErr } = await db
    .from("variants")
    .delete()
    .eq("connection_id", connectionId)
    .eq("side", side)
    .lt("synced_at", now);
  if (delErr) throw new Error(`Erro ao remover variantes antigas (${side}): ${delErr.message}`);
  return rows.length;
}

// Sync de um lado da conexão: tenta primeiro o caminho Shopify Admin GraphQL
// (quando há loja conectada com token válido) e, em qualquer falha/ausência,
// cai no fallback público /products.json — comportamento original preservado.
export async function syncSide(
  db: DB,
  connectionId: string,
  side: "vitrine" | "checkout",
  domain: string,
) {
  try {
    // Import dinâmico: sync.server depende de client.server/service-role e
    // não deve entrar no bundle do client (padrão do projeto).
    const { syncSideViaShopify } = await import("./shopify/sync.server");
    const count = await syncSideViaShopify(db, connectionId, side);
    if (count !== null) return count;
  } catch (error) {
    console.warn(
      `[shopify-sync] caminho Shopify indisponível (${side}), usando fallback: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const products = await fetchStoreProducts(domain, side === "vitrine" ? "Vitrine" : "Checkout");
  return persistShopifyProducts(db, connectionId, side, products);
}

type V = Database["public"]["Tables"]["variants"]["Row"];

export async function loadVariants(db: DB, connectionId: string, side: "vitrine" | "checkout") {
  return fetchAllRows<V>((from, to) =>
    db
      .from("variants")
      .select("*")
      .eq("connection_id", connectionId)
      .eq("side", side)
      .order("id")
      .range(from, to),
  );
}

export async function runAutoMatch(db: DB, connectionId: string) {
  const [vit, chk, matches] = await Promise.all([
    loadVariants(db, connectionId, "vitrine"),
    loadVariants(db, connectionId, "checkout"),
    fetchAllRows<{ vitrine_variant_id: string; source: string }>((f, t) =>
      db
        .from("matches")
        .select("vitrine_variant_id, source")
        .eq("connection_id", connectionId)
        .order("id")
        .range(f, t),
    ),
  ]);
  const manual = new Set(
    matches.filter((m) => m.source === "manual").map((m) => m.vitrine_variant_id),
  );

  const chkByTitle = new Map<string, Map<string, V[]>>();
  for (const c of chk) {
    const t = normalize(c.product_title);
    if (!chkByTitle.has(t)) chkByTitle.set(t, new Map());
    const prods = chkByTitle.get(t)!;
    if (!prods.has(c.product_id)) prods.set(c.product_id, []);
    prods.get(c.product_id)!.push(c);
  }
  const chkBySku = new Map<string, V>();
  for (const c of chk) {
    const s = (c.sku ?? "").trim();
    if (s && !chkBySku.has(s)) chkBySku.set(s, c);
  }
  const vitCountByProduct = new Map<string, number>();
  for (const v of vit)
    vitCountByProduct.set(v.product_id, (vitCountByProduct.get(v.product_id) ?? 0) + 1);
  const optKey = (x: V) => [x.option1, x.option2, x.option3].map(normalize).join("|");

  const inserts: {
    connection_id: string;
    vitrine_variant_id: string;
    checkout_variant_id: string;
    source: string;
  }[] = [];
  for (const v of vit) {
    if (manual.has(v.variant_id)) continue;
    let found: V | undefined;
    const prods = chkByTitle.get(normalize(v.product_title));
    if (prods) {
      for (const variants of prods.values()) {
        found = variants.find((c) => optKey(c) === optKey(v));
        if (found) break;
      }
      if (!found && vitCountByProduct.get(v.product_id) === 1) {
        for (const variants of prods.values()) {
          if (variants.length === 1) {
            found = variants[0];
            break;
          }
        }
      }
    }
    if (!found) {
      const s = (v.sku ?? "").trim();
      if (s) found = chkBySku.get(s);
    }
    if (found) {
      inserts.push({
        connection_id: connectionId,
        vitrine_variant_id: v.variant_id,
        checkout_variant_id: found.variant_id,
        source: "auto",
      });
    }
  }

  const { error: delErr } = await db
    .from("matches")
    .delete()
    .eq("connection_id", connectionId)
    .eq("source", "auto");
  if (delErr) throw new Error(delErr.message);
  for (let i = 0; i < inserts.length; i += 500) {
    const { error } = await db.from("matches").insert(inserts.slice(i, i + 500));
    if (error) throw new Error(`Erro ao gravar matches: ${error.message}`);
  }
  return { matched: inserts.length, manual: manual.size, total: vit.length };
}

export const MAPPINGS_BUCKET = "mappings";

export function mappingObjectPath(connectionId: string) {
  return `mapping_${connectionId}.json`;
}

function publicUrl(db: DB, connectionId: string): string {
  return db.storage.from(MAPPINGS_BUCKET).getPublicUrl(mappingObjectPath(connectionId)).data
    .publicUrl;
}

// Spec: publica {"domain","updated_at","map"} no bucket público "mappings"
// como mapping_{connection_id}.json (upsert, cacheControl 60) e devolve a URL pública.
export async function runPublish(db: DB, connectionId: string) {
  const { data: conn, error } = await db
    .from("connections")
    .select("*")
    .eq("id", connectionId)
    .single();
  if (error || !conn) throw new Error("Conexão não encontrada.");
  const matches = await fetchAllRows<{ vitrine_variant_id: string; checkout_variant_id: string }>(
    (f, t) =>
      db
        .from("matches")
        .select("vitrine_variant_id, checkout_variant_id")
        .eq("connection_id", connectionId)
        .order("id")
        .range(f, t),
  );
  const map: Record<string, string> = {};
  for (const m of matches) map[m.vitrine_variant_id] = m.checkout_variant_id;
  const now = new Date().toISOString();
  const payload = JSON.stringify({
    // shopUrl normaliza (esquema/barra final) e valida; URL quebrada aborta a
    // publicação em vez de virar mapping inválido na vitrine.
    domain: shopUrl(conn.checkout_domain),
    updated_at: now,
    map,
  });
  const { error: upErr } = await db.storage
    .from(MAPPINGS_BUCKET)
    .upload(mappingObjectPath(connectionId), payload, {
      contentType: "application/json",
      cacheControl: "60",
      upsert: true,
    });
  if (upErr) {
    if (upErr.message.toLowerCase().includes("bucket")) {
      throw new Error(
        `Bucket "${MAPPINGS_BUCKET}" não existe no Storage do Supabase. Rode a migration 0002_storage_mappings.sql.`,
      );
    }
    throw new Error(`Erro ao publicar mapeamento: ${upErr.message}`);
  }
  const { error: updErr } = await db
    .from("connections")
    .update({ last_publish_at: now })
    .eq("id", connectionId);
  if (updErr) throw new Error(updErr.message);
  return { count: matches.length, updated_at: now, url: publicUrl(db, connectionId) };
}
