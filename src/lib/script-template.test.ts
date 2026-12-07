// Testes de COMPORTAMENTO do script da vitrine: o código gerado roda num
// sandbox (window/location/fetch falsos; document real do jsdom) e verificamos
// para onde o cliente é mandado em cada situação.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildScript } from "./script-template";

const MAP_URL = "https://abc.supabase.co/storage/v1/object/public/mappings/mapping_1.json";
const CHECKOUT = "https://chk.myshopify.com";
const VALID_MAP = {
  domain: CHECKOUT,
  updated_at: "2026-10-07",
  map: { "1001": "2001", "1002": "2002" },
};

type Handler = (e: unknown) => void;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

// Monta o sandbox. `mapQueue`: respostas sucessivas do mapa (a última repete).
function boot(opts: {
  mapQueue: (() => Response)[];
  cart?: unknown;
  search?: string;
  analytics?: unknown;
}) {
  const code = buildScript(MAP_URL)
    .replace(/^<script>\n?/, "")
    .replace(/<\/script>$/, "");
  const loc = { href: "", search: opts.search ?? "" };
  const handlers: Record<string, Handler[]> = {};
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const queue = [...opts.mapQueue];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.startsWith(MAP_URL)) {
      const next = queue.length > 1 ? queue.shift()! : queue[0]!;
      return next();
    }
    if (url === "/cart.js") return json(opts.cart ?? { items: [] });
    if (url === "/cart/add.js") return json({ ok: true });
    throw new Error(`fetch inesperado: ${url}`);
  });
  const fakeWindow = {
    location: loc,
    ShopifyAnalytics: opts.analytics,
    addEventListener: (type: string, fn: Handler) => {
      (handlers[type] ??= []).push(fn);
    },
  };
  const run = new Function("window", "location", "fetch", code);
  run(fakeWindow, loc, fetchMock);

  const fire = (type: "click" | "submit", target: Element, extra: Record<string, unknown> = {}) => {
    const e = { target, preventDefault: vi.fn(), stopImmediatePropagation: vi.fn(), ...extra };
    for (const h of handlers[type] ?? []) h(e);
    return e;
  };
  const mapFetches = () => calls.filter((c) => c.url.startsWith(MAP_URL)).length;
  const addToCartCalls = () => calls.filter((c) => c.url === "/cart/add.js");
  return { loc, fire, calls, mapFetches, addToCartCalls };
}

const settle = () => vi.advanceTimersByTimeAsync(5000);

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});
afterEach(() => {
  vi.useRealTimers();
});

describe("buildScript", () => {
  it("não deixa placeholder e embute a URL do mapa", () => {
    const out = buildScript(MAP_URL);
    expect(out).not.toContain("MAP_URL_AQUI");
    expect(out).toContain(`var MAP_URL = '${MAP_URL}';`);
    expect(out.startsWith("<script>")).toBe(true);
    expect(out.trimEnd().endsWith("</script>")).toBe(true);
  });
});

describe("checkout a partir do carrinho", () => {
  it("todos os itens com par → checkout externo, somando quantidades e levando atribuição", async () => {
    document.body.innerHTML =
      '<form action="/cart"><button name="checkout">Finalizar</button></form>';
    const s = boot({
      mapQueue: [() => json(VALID_MAP)],
      cart: {
        items: [
          { variant_id: 1001, sku: "A", quantity: 2 },
          { variant_id: "gid://shopify/ProductVariant/1002", sku: null, quantity: 1 },
          { variant_id: 1001, sku: "A", quantity: 1 },
        ],
      },
      search: "?utm_source=fb&foo=bar&discount=PROMO10",
    });
    await settle();
    const e = s.fire("click", document.querySelector("button")!);
    await settle();
    expect(e.preventDefault).toHaveBeenCalled();
    expect(s.loc.href).toBe(`${CHECKOUT}/cart/2001:3,2002:1?utm_source=fb&discount=PROMO10`);
    // preconnect ao checkout feito no load
    expect(
      document.head.querySelector(`link[rel="preconnect"][href="${CHECKOUT}"]`),
    ).not.toBeNull();
  });

  it("domínio do mapping com barra final não gera caminho duplo no carrinho", async () => {
    document.body.innerHTML =
      '<form action="/cart"><button name="checkout">Finalizar</button></form>';
    const s = boot({
      mapQueue: [() => json({ ...VALID_MAP, domain: `${CHECKOUT}/` })],
      cart: { items: [{ variant_id: 1001, sku: "A", quantity: 2 }] },
    });
    await settle();
    s.fire("click", document.querySelector("button")!);
    await settle();
    expect(s.loc.href).toBe(`${CHECKOUT}/cart/2001:2`);
  });

  it("checkout em subdomínio do apex (arquitetura sem aviso de saída) é preservado na URL", async () => {
    const SUB = "https://checkout.minhaloja.com";
    document.body.innerHTML =
      '<form action="/cart"><button name="checkout">Finalizar</button></form>';
    const s = boot({
      mapQueue: [() => json({ ...VALID_MAP, domain: SUB })],
      cart: { items: [{ variant_id: 1001, sku: "A", quantity: 1 }] },
      search: "?utm_source=ig&fbclid=abc",
    });
    await settle();
    s.fire("click", document.querySelector("button")!);
    await settle();
    expect(s.loc.href).toBe(`${SUB}/cart/2001:1?utm_source=ig&fbclid=abc`);
  });

  it("algum item sem par → checkout nativo (nunca descarta itens)", async () => {
    document.body.innerHTML = '<a href="/checkout">Checkout</a>';
    const s = boot({
      mapQueue: [() => json(VALID_MAP)],
      cart: {
        items: [
          { variant_id: 1001, quantity: 1 },
          { variant_id: 9999, sku: "ABC", quantity: 1 },
        ],
      },
    });
    await settle();
    s.fire("click", document.querySelector("a")!);
    await settle();
    expect(s.loc.href).toBe("/checkout");
  });

  it("carrinho vazio → checkout nativo", async () => {
    document.body.innerHTML = '<button class="cart__checkout">Ir</button>';
    const s = boot({ mapQueue: [() => json(VALID_MAP)], cart: { items: [] } });
    await settle();
    s.fire("click", document.querySelector("button")!);
    await settle();
    expect(s.loc.href).toBe("/checkout");
  });

  it("mapa indisponível: tenta de novo com backoff, não envenena o cache e cai no nativo", async () => {
    document.body.innerHTML = '<button name="checkout">Ir</button>';
    // load: 4 tentativas inválidas ({} sem domain/map e 404). Depois passa a valer.
    const s = boot({
      mapQueue: [
        () => json({}),
        () => json({}, 404),
        () => json({ domain: "nao-e-url", map: {} }),
        () => json({}),
        () => json(VALID_MAP),
      ],
      cart: { items: [{ variant_id: 1001, quantity: 1 }] },
    });
    await settle();
    expect(s.mapFetches()).toBe(4); // 0/250/600/1200ms

    s.fire("click", document.querySelector("button")!);
    await settle();
    // o clique refez a busca (não ficou com payload inválido em cache) e, válido, redirecionou
    expect(s.mapFetches()).toBe(5);
    expect(s.loc.href).toBe(`${CHECKOUT}/cart/2001:1`);
  });

  it("falha persistente do mapa no clique → checkout nativo", async () => {
    document.body.innerHTML = '<button name="checkout">Ir</button>';
    const s = boot({
      mapQueue: [() => json({}, 500)],
      cart: { items: [{ variant_id: 1001, quantity: 1 }] },
    });
    await settle();
    s.fire("click", document.querySelector("button")!);
    await settle();
    expect(s.loc.href).toBe("/checkout");
  });

  it("submit do form de checkout e botão PayPal do carrinho também são interceptados", async () => {
    document.body.innerHTML =
      '<form action="/checkout"><input type="submit"></form><button name="goto_pp">PayPal</button>';
    const s = boot({
      mapQueue: [() => json(VALID_MAP)],
      cart: { items: [{ variant_id: 1002, quantity: 2 }] },
    });
    await settle();
    const e = s.fire("submit", document.querySelector("form")!);
    await settle();
    expect(e.preventDefault).toHaveBeenCalled();
    expect(s.loc.href).toBe(`${CHECKOUT}/cart/2002:2`);
    expect(document.querySelector('[name="goto_pp"]')!.matches("[name='goto_pp']")).toBe(true);
  });

  it("botão de checkout do cart drawer MoonBundle (ícone/texto internos) → checkout externo", async () => {
    // Markup real do app: <button type="button" class="moonbundle-cart-drawer-checkout">
    // com spans/svg dentro; o app navega via window.location.href = "/checkout".
    document.body.innerHTML =
      '<div class="moonbundle-cart-drawer-content"><button type="button" class="moonbundle-cart-drawer-checkout"><span>Finalizar compra</span></button></div>';
    const s = boot({
      mapQueue: [() => json(VALID_MAP)],
      cart: { items: [{ variant_id: 1001, quantity: 1 }] },
    });
    await settle();
    const e = s.fire("click", document.querySelector(".moonbundle-cart-drawer-checkout span")!);
    await settle();
    expect(e.preventDefault).toHaveBeenCalled();
    expect(e.stopImmediatePropagation).toHaveBeenCalled();
    expect(s.loc.href).toBe(`${CHECKOUT}/cart/2001:1`);
  });
});

describe("comprar agora", () => {
  it("variante no select[name=id] com quantidade → checkout externo", async () => {
    document.body.innerHTML = `
      <form action="/cart/add">
        <select name="id"><option value="1002" selected>P</option></select>
        <input name="quantity" value="3">
        <button class="shopify-payment-button__button">Comprar agora</button>
      </form>`;
    const s = boot({ mapQueue: [() => json(VALID_MAP)] });
    await settle();
    s.fire("click", document.querySelector("button")!);
    await settle();
    expect(s.loc.href).toBe(`${CHECKOUT}/cart/2002:3`);
  });

  it("variante sem par → adiciona ao carrinho e vai ao checkout nativo", async () => {
    document.body.innerHTML = `
      <form action="/cart/add">
        <input name="id" value="5555"><input name="quantity" value="2">
        <button class="dynamic-checkout__button">Comprar agora</button>
      </form>`;
    const s = boot({ mapQueue: [() => json(VALID_MAP)] });
    await settle();
    s.fire("click", document.querySelector("button")!);
    await settle();
    const add = s.addToCartCalls();
    expect(add).toHaveLength(1);
    expect(JSON.parse(add[0]!.init!.body as string)).toEqual({
      items: [{ id: 5555, quantity: 2 }],
    });
    expect(s.loc.href).toBe("/checkout");
  });

  it("sem form: usa ShopifyAnalytics.meta.selectedVariantId", async () => {
    document.body.innerHTML = '<div data-shopify="payment-button"><button>Pay</button></div>';
    const s = boot({
      mapQueue: [() => json(VALID_MAP)],
      analytics: { meta: { selectedVariantId: "1001" } },
    });
    await settle();
    s.fire("click", document.querySelector("button")!);
    await settle();
    expect(s.loc.href).toBe(`${CHECKOUT}/cart/2001:1`);
  });

  it("variante não encontrada → checkout nativo (clique nunca morre)", async () => {
    document.body.innerHTML = '<button class="shopify-payment-button__button">Pay</button>';
    const s = boot({ mapQueue: [() => json(VALID_MAP)] });
    await settle();
    s.fire("click", document.querySelector("button")!);
    await settle();
    expect(s.loc.href).toBe("/checkout");
  });
});
