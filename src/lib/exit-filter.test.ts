import { describe, expect, it } from "vitest";

import { buildExitFilterScript, validateExitFilterHosts } from "./exit-filter";

// limpeza entre testes: o filtro é idempotente via window.__hiddenfyExitFilter
function resetFilter() {
  delete (window as unknown as { __hiddenfyExitFilter?: boolean }).__hiddenfyExitFilter;
  window.dispatchEvent(new Event("load"));
}

// O dono real de addEventListener: no Chrome e EventTarget.prototype; em
// alguns motores (jsdom) e uma propriedade propria do Window. Os testes
// acompanham o dono para nao depender do motor.
function ownerOfAddEventListener(target: object): object {
  let obj: object | null = target;
  while (obj) {
    if (Object.prototype.hasOwnProperty.call(obj, "addEventListener")) return obj;
    obj = Object.getPrototypeOf(obj);
  }
  throw new Error("addEventListener nao encontrado");
}

// O artefato é um <script> completo (para o Liquid). Nos testes de
// comportamento usamos só o corpo JS.
function filterBody(hosts: string[]): string {
  return buildExitFilterScript(hosts)
    .replace(/^\s*<script>\s*/, "")
    .replace(/\s*<\/script>\s*$/, "");
}

describe("validateExitFilterHosts", () => {
  it("normaliza esquema, caixa e barra final", () => {
    expect(validateExitFilterHosts([" HTTPS://Checkout.MinhaLoja.com/// "])).toEqual([
      "checkout.minhaloja.com",
    ]);
  });

  it("deduplica preservando a ordem", () => {
    expect(validateExitFilterHosts(["b.example.com", "a.example.com", "B.example.com"])).toEqual([
      "b.example.com",
      "a.example.com",
    ]);
  });

  it("rejeita domínios de plataforma Shopify (myshopify.com, shopify.com, shop.app)", () => {
    expect(() => validateExitFilterHosts(["myshopify.com"])).toThrow(/não permitido/i);
    expect(() => validateExitFilterHosts(["loja.myshopify.com"])).toThrow(/não permitido/i);
    expect(() => validateExitFilterHosts(["shopify.com"])).toThrow(/não permitido/i);
    expect(() => validateExitFilterHosts(["checkout.shop.app"])).toThrow(/não permitido/i);
  });

  it("rejeita lista vazia e hosts malformados", () => {
    expect(() => validateExitFilterHosts([])).toThrow(/ao menos um host/i);
    expect(() => validateExitFilterHosts(null)).toThrow(/ao menos um host/i);
    expect(() => validateExitFilterHosts([""])).toThrow(/inválido/i);
    expect(() => validateExitFilterHosts(["loja.example.com/cart"])).toThrow(/inválido/i);
    expect(() => validateExitFilterHosts(["loja example com"])).toThrow(/inválido/i);
  });
});

describe("buildExitFilterScript", () => {
  it("embuta os hosts validados, sem placeholder nem hosts fixos", () => {
    const out = buildExitFilterScript(["checkout.minhaloja.com"]);
    expect(out).not.toContain("HOSTS_AQUI");
    expect(out).toContain('HOSTS = ["checkout.minhaloja.com"]');
    expect(out.startsWith("<script>")).toBe(true);
    expect(out.trimEnd().endsWith("</script>")).toBe(true);
  });

  it("gere JS válido e com as proteções (idempotência, atribuição, restauração)", () => {
    const out = filterBody(["checkout.minhaloja.com"]);
    expect(() => new Function(out)).not.toThrow();
    expect(out).toContain("window.__hiddenfyExitFilter");
    expect(out).toContain("shopify.exit_interstitial");
    expect(out).toContain("addEventListener('load'");
  });

  it("a lista é gerada — sem valores fixos no código", () => {
    expect(buildExitFilterScript(["a.example.com"])).toContain('["a.example.com"]');
    expect(buildExitFilterScript(["b.example.com"])).toContain('["b.example.com"]');
    expect(buildExitFilterScript(["a.example.com"])).not.toContain("b.example.com");
  });
});

describe("comportamento do filtro (contrato com o interceptor da Shopify)", () => {
  // Executa um "interceptor" de mentira com document.currentScript apontando
  // para um script atribuído — exatamente como a Shopify faz durante a própria
  // execução inline. O filtro só age nesse contexto.
  function runAsShopifyScript(code: string) {
    const fake = document.createElement("script");
    fake.setAttribute("data-source-attribution", "shopify.exit_interstitial");
    Object.defineProperty(document, "currentScript", { configurable: true, get: () => fake });
    try {
      new Function(code)();
    } finally {
      delete (document as unknown as { currentScript?: unknown }).currentScript;
    }
  }

  it("não repassa cliques e navegações do interceptor para hosts autorizados; outros seguem", () => {
    document.body.innerHTML =
      '<a id="ok" href="https://checkout.minhaloja.com/cart/1:1">ok</a>' +
      '<a id="bad" href="https://evil.example.net/">bad</a>';
    const w = window as unknown as {
      navigation?: EventTarget;
      __t?: { clicks: string[]; navs: string[] };
    };
    w.navigation = new EventTarget();
    new Function(filterBody(["checkout.minhaloja.com"]))();
    runAsShopifyScript(`
      window.__t = { clicks: [], navs: [] };
      window.addEventListener("click", function (e) { window.__t.clicks.push(e.target.id); }, true);
      window.navigation.addEventListener("navigate", function (e) { window.__t.navs.push(e.destination.url); });
    `);
    document
      .getElementById("ok")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    document
      .getElementById("bad")!
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    const nav = (url: string) => {
      const ev = new Event("navigate") as Event & { destination: { url: string } };
      ev.destination = { url };
      w.navigation!.dispatchEvent(ev);
    };
    nav("https://checkout.minhaloja.com/cart/1:1");
    nav("https://evil.example.net/x");
    expect(w.__t!.clicks).toEqual(["bad"]);
    expect(w.__t!.navs).toEqual(["https://evil.example.net/x"]);
    resetFilter();
  });

  it("listeners registrados fora do contexto do interceptor passam direto", () => {
    const owner = ownerOfAddEventListener(window);
    const before = Object.getOwnPropertyDescriptor(owner, "addEventListener");
    new Function(filterBody(["checkout.minhaloja.com"]))();
    let fired = 0;
    const el = document.createElement("div");
    document.body.appendChild(el);
    el.addEventListener("click", () => {
      fired += 1;
    });
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(fired).toBe(1);
    // O dono do metodo foi interceptado (a forma exata varia por motor:
    // no Chrome e EventTarget.prototype, em alguns motores e o proprio window).
    expect(Object.getOwnPropertyDescriptor(owner, "addEventListener")!.value).not.toBe(
      before!.value ?? before!.get,
    );
    resetFilter();
  });

  it("restaura o metodo original no load", () => {
    const owner = ownerOfAddEventListener(window);
    const before = Object.getOwnPropertyDescriptor(owner, "addEventListener")!;
    const beforeFn = before.value ?? before.get;
    new Function(filterBody(["checkout.minhaloja.com"]))();
    const during = Object.getOwnPropertyDescriptor(owner, "addEventListener")!;
    expect(during.value).not.toBe(beforeFn);
    window.dispatchEvent(new Event("load"));
    // O descriptor original volta intacto (data property ou accessor).
    const after = Object.getOwnPropertyDescriptor(owner, "addEventListener")!;
    expect(after.value).toBe(before.value);
    expect(after.get).toBe(before.get);
    expect(after.set).toBe(before.set);
    expect(after.enumerable).toBe(before.enumerable);
    expect(after.configurable).toBe(before.configurable);
  });
});
