import { describe, expect, it } from "vitest";

import {
  buildExitFilterSnippet,
  buildSnippet,
  EXIT_FILTER_SNIPPET_FILENAME,
  hasExitFilterBlock,
  hasRenderBlock,
  injectExitFilterBlock,
  injectRenderBlock,
  LAYOUT_FILENAME,
  removeExitFilterBlock,
  removeRenderBlock,
  RENDER_BLOCK,
  SNIPPET_FILENAME,
} from "./theme-script";

const LAYOUT = `<!doctype html>
<html>
  <head><title>Loja</title></head>
  <body>
    {{ content_for_layout }}
    <script>var fake = "</body>";</script>
  </body>
</html>
`;

describe("nomes de arquivo", () => {
  it("snippet e layout no tema", () => {
    expect(SNIPPET_FILENAME).toBe("snippets/vinculo-redirect.liquid");
    expect(LAYOUT_FILENAME).toBe("layout/theme.liquid");
  });
});

describe("buildSnippet", () => {
  it("embrulha o script real em {% raw %} com a URL do mapeamento", () => {
    const url = "https://x.supabase.co/storage/v1/object/public/mappings/mapping_1.json";
    const snippet = buildSnippet(url);
    expect(snippet.startsWith("{% raw %}")).toBe(true);
    expect(snippet.trimEnd().endsWith("{% endraw %}")).toBe(true);
    expect(snippet).toContain(`var MAP_URL = '${url}';`);
    expect(snippet).toContain("<script>");
  });
});

describe("injectRenderBlock", () => {
  it("insere antes do ÚLTIMO </body>", () => {
    const out = injectRenderBlock(LAYOUT);
    const idxBlock = out.indexOf(RENDER_BLOCK);
    const idxFake = out.indexOf('"</body>"');
    const idxReal = out.lastIndexOf("</body>");
    expect(idxBlock).toBeGreaterThan(idxFake);
    expect(idxBlock).toBeLessThan(idxReal);
    expect(out).toContain("{% render 'vinculo-redirect' %}");
  });

  it("é idempotente (não duplica)", () => {
    const once = injectRenderBlock(LAYOUT);
    expect(injectRenderBlock(once)).toBe(once);
    expect(once.split("vinculo-redirect:start").length - 1).toBe(1);
  });

  it("sem </body>, anexa ao final", () => {
    const out = injectRenderBlock("<div>sem body</div>\n\n");
    expect(out).toBe(`<div>sem body</div>\n${RENDER_BLOCK}\n`);
  });

  it("reconhece render manual avulso como instalado", () => {
    const manual = LAYOUT.replace("</body>", "{% render 'vinculo-redirect' %}\n</body>");
    expect(hasRenderBlock(manual)).toBe(true);
    expect(injectRenderBlock(manual)).toBe(manual);
  });
});

describe("removeRenderBlock", () => {
  it("remove o bloco marcado e devolve o layout original", () => {
    const out = removeRenderBlock(injectRenderBlock(LAYOUT));
    expect(out).toBe(LAYOUT);
    expect(hasRenderBlock(out)).toBe(false);
  });

  it("remove também um render avulso", () => {
    const manual = LAYOUT.replace("</body>", "  {%- render 'vinculo-redirect' -%}\n</body>");
    expect(removeRenderBlock(manual)).toBe(LAYOUT);
  });

  it("não altera layouts sem o script", () => {
    expect(removeRenderBlock(LAYOUT)).toBe(LAYOUT);
  });
});

describe("bloco do filtro de saída (posição antes de <head>)", () => {
  it("insere o render logo após <html> e antes de <head>, uma vez só", () => {
    const out = injectExitFilterBlock(LAYOUT);
    expect(out).not.toBeNull();
    const blockAt = out!.indexOf("vinculo-exit-filter:start");
    expect(blockAt).toBeGreaterThan(out!.indexOf("<html>"));
    expect(blockAt).toBeLessThan(out!.indexOf("<head>"));
    expect(injectExitFilterBlock(out!)).toBe(out!);
  });

  it("devolve null sem tag <html> — instalação deve recusar (ordem não garantida)", () => {
    expect(injectExitFilterBlock("<head></head><body></body>")).toBeNull();
  });

  it("round-trip instalar → remover devolve o layout original", () => {
    const out = injectExitFilterBlock(LAYOUT)!;
    expect(hasExitFilterBlock(out)).toBe(true);
    expect(hasExitFilterBlock(LAYOUT)).toBe(false);
    expect(removeExitFilterBlock(out)).toBe(LAYOUT);
    expect(removeExitFilterBlock(LAYOUT)).toBe(LAYOUT);
  });

  it("não altera layouts que começam com quebra de linha", () => {
    const leading = `\n${LAYOUT}`;
    expect(removeExitFilterBlock(leading)).toBe(leading);
  });

  it("round-trip preserva o layout quando <html> está na mesma linha do <head>", () => {
    const compact = "<!doctype html><html><head></head><body></body></html>";
    const out = injectExitFilterBlock(compact)!;
    expect(out.indexOf("vinculo-exit-filter:start")).toBeGreaterThan(out.indexOf("<html>"));
    expect(out.indexOf("vinculo-exit-filter:start")).toBeLessThan(out.indexOf("<head>"));
    expect(removeExitFilterBlock(out)).toBe(compact);
  });
});

describe("buildExitFilterSnippet", () => {
  it("embrulha em {% raw %} com os hosts da conexão", () => {
    const s = buildExitFilterSnippet(["checkout.minhaloja.com"]);
    expect(s.startsWith("{% raw %}")).toBe(true);
    expect(s).toContain("{% endraw %}");
    expect(s).toContain("checkout.minhaloja.com");
  });

  it("nome do snippet bate com o arquivo gerado", () => {
    expect(EXIT_FILTER_SNIPPET_FILENAME).toBe("snippets/vinculo-exit-filter.liquid");
  });
});
