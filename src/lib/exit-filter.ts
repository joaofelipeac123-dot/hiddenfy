// Filtro de saída opcional (experimente com o cuidado descrito no README).
//
// A Shopify injeta em toda loja o script `shopify.exit_interstitial`, que exige
// confirmação antes de levar o cliente a um domínio fora da allowlist da própria
// loja. Este módulo gera um script que, executado ANTES do interceptor (ver
// theme-script.injectExitFilterBlock), filtra o registro dos listeners dele:
// navegações para os hosts autorizados desta conexão seguem sem o aviso.
//
// Fatos que sustentam a implementação (validados com o código real da Shopify
// em Chrome, 2026-10-21 — ver testes e relatório):
//  - o interceptor registra `click`/`auxclick` (captura) em window e
//    `navigate` em window.navigation DURANTE sua própria execução inline,
//    com document.currentScript apontando para si (data-source-attribution);
//  - a ordem é obrigatória: depois do interceptor, os listeners já registrados
//    não são filtrados (o aviso apenas volta — falha benigna);
//  - hosts vêm SEMPRE da configuração da conexão (checkout_domain), validados
//    no servidor — nada fixo no código e nenhuma entrada arbitrária.
import { cleanDomainHost, isValidShopDomain } from "./domains";

// Nunca autorizar domínios de plataforma: autorizar "myshopify.com" desligaria
// o aviso para TODAS as lojas Shopify (proteção ampliada demais).
const DENY_SUFFIXES = ["myshopify.com", "shopify.com", "shop.app"];

export function validateExitFilterHosts(hosts: string[] | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of hosts ?? []) {
    const host = cleanDomainHost(String(raw ?? ""));
    if (!isValidShopDomain(host)) {
      throw new Error(
        `Host do filtro de saída inválido: "${raw}". Use apenas o host, ex.: checkout.sualoja.com.`,
      );
    }
    if (DENY_SUFFIXES.some((d) => host === d || host.endsWith(`.${d}`))) {
      throw new Error(
        `Host do filtro de saída não permitido: "${raw}" (domínio de plataforma Shopify).`,
      );
    }
    if (!out.includes(host)) out.push(host);
  }
  if (out.length === 0) {
    throw new Error("Informe ao menos um host para o filtro de saída.");
  }
  return out;
}

export function buildExitFilterScript(hosts: string[]): string {
  return TEMPLATE.replace("HOSTS_AQUI", JSON.stringify(hosts));
}

const TEMPLATE = `<script>
(function () {
  var HOSTS = HOSTS_AQUI;
  if (window.__hiddenfyExitFilter) { return; }
  var set = {};
  var valid = false;
  for (var i = 0; i < HOSTS.length; i += 1) {
    var h = String(HOSTS[i] || '').toLowerCase()
      .replace(/^\\s+|\\s+$/g, '')
      .replace(/^https?:\\/\\//, '')
      .replace(/\\/+$/, '');
    if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h)) {
      set[h] = true;
      valid = true;
    }
  }
  if (!valid) { return; }

  // Mesma semântica de sufixo do matcher da Shopify: sobe ponto a ponto.
  function allowed(host) {
    if (!host) { return false; }
    host = host.toLowerCase();
    for (var k = host; ; ) {
      if (set[k]) { return true; }
      var d = k.indexOf('.');
      if (d === -1) { return false; }
      k = k.slice(d + 1);
    }
  }
  function hostOf(href) {
    try { return new URL(href, document.baseURI).hostname; } catch (e) { return null; }
  }
  function linkHost(e) {
    try {
      var path = e.composedPath ? e.composedPath() : [];
      for (var j = 0; j < path.length; j += 1) {
        var node = path[j];
        var tag = node && node.localName;
        if (tag === 'a' || tag === 'area') {
          var href = node.getAttribute('href');
          if (href === null && node.getAttributeNS) {
            href = node.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
          }
          if (href !== null) { return hostOf(href); }
        }
      }
    } catch (e) {}
    return null;
  }

  var proto = EventTarget.prototype;
  var originalAEL = proto.addEventListener;
  // O metodo pode ter varios donos: no Chrome, window.addEventListener e
  // window.navigation.addEventListener vem AMBOS de EventTarget.prototype; em
  // alguns motores (ex.: jsdom) o Window tem uma propriedade propria. Para
  // interceptar nos dois casos, descemos a cadeia de prototipos ate o dono
  // real de cada alvo (window e window.navigation) e patchamos esse dono —
  // uma vez por dono (os dois podem ser o mesmo objeto).
  function ownerOf(target, name) {
    var obj = target;
    while (obj) {
      if (Object.prototype.hasOwnProperty.call(obj, name)) { return obj; }
      obj = Object.getPrototypeOf(obj);
    }
    return null;
  }

  // O wrapper so age quando o script em execucao e o interceptor da Shopify
  // (document.currentScript) e quando o alvo e o esperado.
  function wrap(listener, target, type) {
    var inner = listener;
    if ((type === 'click' || type === 'auxclick') && target === window) {
      return function (e) {
        var host = linkHost(e);
        if (host && allowed(host)) { return; }
        return inner.call(this, e);
      };
    }
    if (type === 'navigate' && window.navigation && target === window.navigation) {
      return function (e) {
        var url = '';
        try { url = e.destination.url; } catch (err) {}
        var host = hostOf(url);
        if (host && allowed(host)) { return; }
        return inner.call(this, e);
      };
    }
    return null;
  }

  function makePatch(original) {
    return function (type, listener, options) {
      var s = document.currentScript;
      if (s && s.getAttribute && s.getAttribute('data-source-attribution') === 'shopify.exit_interstitial' && typeof listener === 'function') {
        var wrapped = wrap(listener, this, type);
        if (wrapped) { listener = wrapped; }
      }
      return original.call(this, type, listener, options);
    };
  }

  var restores = [];
  var owners = [];
  var targets = [window];
  if (window.navigation) { targets.push(window.navigation); }
  for (var t = 0; t < targets.length; t += 1) {
    var owner = ownerOf(targets[t], 'addEventListener');
    if (!owner || owners.indexOf(owner) !== -1) { continue; }
    owners.push(owner);
    var desc = Object.getOwnPropertyDescriptor(owner, 'addEventListener');
    if (!desc || !desc.configurable) { continue; }
    // O metodo pode ser data property (navegadores) ou accessor (alguns
    // motores). Nos dois casos precisamos da funcao realmente usada.
    var current = null;
    if (typeof desc.value === 'function') {
      current = desc.value;
    } else if (typeof desc.get === 'function') {
      try { current = desc.get.call(targets[t]); } catch (err) { current = null; }
    }
    if (typeof current !== 'function') { continue; }
    var patched = makePatch(current);
    try {
      Object.defineProperty(owner, 'addEventListener', {
        configurable: desc.configurable,
        enumerable: desc.enumerable,
        writable: true,
        value: patched,
      });
      restores.push((function (o, d, p) {
        return function () {
          if (o.addEventListener === p) {
            Object.defineProperty(o, 'addEventListener', d);
          }
        };
      })(owner, desc, patched));
    } catch (err) {}
  }

  window.__hiddenfyExitFilter = true;
  // Restaura os metodos no load: os listeners ja registrados mantem o filtro
  // (closure), e o resto da pagina volta ao metodo original — menor impacto em
  // apps de terceiros. Se a Shopify re-registrar listeners depois disso, eles
  // saem sem filtro (o aviso apenas volta; falha benigna).
  window.addEventListener('load', function () {
    for (var i = 0; i < restores.length; i += 1) {
      try { restores[i](); } catch (err) {}
    }
  });
})();
</script>`;
