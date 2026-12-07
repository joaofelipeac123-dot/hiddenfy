// Client-safe (puro): conteúdo e manipulação do script de redirecionamento
// no tema da vitrine. O script em si é o mesmo da aba "Script" (buildScript);
// aqui ele vira um snippet Liquid renderizado antes de </body> em
// layout/theme.liquid, entre marcadores que evitam duplicar a instalação.
import { buildExitFilterScript } from "@/lib/exit-filter";
import { buildScript } from "@/lib/script-template";

export const SNIPPET_NAME = "vinculo-redirect";
export const SNIPPET_FILENAME = `snippets/${SNIPPET_NAME}.liquid`;
export const LAYOUT_FILENAME = "layout/theme.liquid";

const START_MARKER = "{% comment %}vinculo-redirect:start{% endcomment %}";
const END_MARKER = "{% comment %}vinculo-redirect:end{% endcomment %}";
export const RENDER_BLOCK = `${START_MARKER}{% render '${SNIPPET_NAME}' %}${END_MARKER}`;

const RENDER_TAG_RE = new RegExp(`\\{%-?\\s*render\\s+'${SNIPPET_NAME}'\\s*-?%\\}`);

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// {% raw %} garante que a Shopify não interprete nada do JS como Liquid.
export function buildSnippet(mapUrl: string): string {
  return `{% raw %}\n${buildScript(mapUrl)}\n{% endraw %}\n`;
}

export function hasRenderBlock(layout: string): boolean {
  return layout.includes(START_MARKER) || RENDER_TAG_RE.test(layout);
}

// Insere antes do ÚLTIMO </body>; sem </body>, anexa ao final. Idempotente.
export function injectRenderBlock(layout: string): string {
  if (hasRenderBlock(layout)) return layout;
  const matches = [...layout.matchAll(/<\/body\s*>/gi)];
  const last = matches.at(-1);
  if (!last || last.index === undefined) {
    return `${layout.replace(/\s*$/, "")}\n${RENDER_BLOCK}\n`;
  }
  // Preserva a indentação: se </body> está sozinho na linha, o bloco entra
  // numa linha própria com o mesmo recuo.
  const lineStart = layout.lastIndexOf("\n", last.index) + 1;
  const indent = layout.slice(lineStart, last.index);
  if (/^[ \t]*$/.test(indent)) {
    return `${layout.slice(0, lineStart)}${indent}${RENDER_BLOCK}\n${layout.slice(lineStart)}`;
  }
  return `${layout.slice(0, last.index)}${RENDER_BLOCK}\n${layout.slice(last.index)}`;
}

// Remove o bloco marcado e qualquer render avulso do snippet (ex.: instalação manual).
export function removeRenderBlock(layout: string): string {
  const marked = new RegExp(
    `[ \\t]*${escapeRegExp(START_MARKER)}[\\s\\S]*?${escapeRegExp(END_MARKER)}\\n?`,
    "g",
  );
  const bare = new RegExp(`[ \\t]*${RENDER_TAG_RE.source}\\n?`, "g");
  return layout.replace(marked, "").replace(bare, "");
}

// ---------------------------------------------------------------------------
// Filtro de saída (exit filter) — snippet OPCIONAL que deve ser renderizado
// IMEDIATAMENTE DEPOIS da tag <html>, para rodar antes do
// shopify.exit_interstitial que a Shopify injeta no topo do <head>. A ordem é
// obrigatória: sem ela os listeners do interceptor já estão registrados e o
// filtro não tem efeito (o aviso apenas volta — falha benigna).
// ---------------------------------------------------------------------------
export const EXIT_FILTER_SNIPPET_NAME = "vinculo-exit-filter";
export const EXIT_FILTER_SNIPPET_FILENAME = `snippets/${EXIT_FILTER_SNIPPET_NAME}.liquid`;

const EXIT_START_MARKER = "{% comment %}vinculo-exit-filter:start{% endcomment %}";
const EXIT_END_MARKER = "{% comment %}vinculo-exit-filter:end{% endcomment %}";
export const EXIT_FILTER_RENDER_BLOCK = `${EXIT_START_MARKER}{% render '${EXIT_FILTER_SNIPPET_NAME}' %}${EXIT_END_MARKER}`;

const EXIT_RENDER_TAG_RE = new RegExp(
  `\\{%-?\\s*render\\s+'${EXIT_FILTER_SNIPPET_NAME}'\\s*-?%\\}`,
);
const HTML_OPEN_RE = /<html\b[^>]*>/i;

// {% raw %} mantém o JS intacto para o Liquid, igual ao snippet principal.
export function buildExitFilterSnippet(hosts: string[]): string {
  return `{% raw %}\n${buildExitFilterScript(hosts)}\n{% endraw %}\n`;
}

export function hasExitFilterBlock(layout: string): boolean {
  return layout.includes(EXIT_START_MARKER) || EXIT_RENDER_TAG_RE.test(layout);
}

// Insere o render imediatamente após a ABERTURA de <html> (antes de <head>).
// Idempotente. Retorna null quando não há tag <html> — nesse caso a posição
// correta não pode ser garantida e a instalação deve recusar (sem writes).
export function injectExitFilterBlock(layout: string): string | null {
  if (hasExitFilterBlock(layout)) return layout;
  const m = HTML_OPEN_RE.exec(layout);
  if (!m || m.index === undefined) return null;
  const insertAt = m.index + m[0].length;
  const after = layout.slice(insertAt);
  // O bloco entra em uma linha propria e CONSOME a quebra de linha que vinha
  // depois de <html>: assim removeExitFilterBlock (que come o \n seguinte)
  // devolve o layout original byte a byte.
  const sep = after.startsWith("\n") ? "\n" : "";
  const rest = after.startsWith("\n") ? after.slice(1) : after;
  return `${layout.slice(0, insertAt)}${sep}${EXIT_FILTER_RENDER_BLOCK}\n${rest}`;
}

export function removeExitFilterBlock(layout: string): string {
  const marked = new RegExp(
    `[ \\t]*${escapeRegExp(EXIT_START_MARKER)}[\\s\\S]*?${escapeRegExp(EXIT_END_MARKER)}\\n?`,
    "g",
  );
  const bare = new RegExp(`[ \\t]*${EXIT_RENDER_TAG_RE.source}\\n?`, "g");
  // O \\n? final consome exatamente a quebra que a injeção adds depois do
  // bloco, então o round-trip devolve o layout original byte a byte. Layouts
  // SEM o bloco não são alterados.
  return layout.replace(marked, "").replace(bare, "");
}
