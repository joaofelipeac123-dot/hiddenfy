export function buildScript(mapUrl: string) {
  return TEMPLATE.replace("MAP_URL_AQUI", mapUrl);
}

// Script instalado na vitrine (aba Script / snippet do tema). Regras:
//  - redireciona ao checkout externo SOMENTE se todos os itens tiverem par;
//  - qualquer impossibilidade (item sem par, mapa indisponível, carrinho
//    vazio, variante não encontrada) cai no checkout nativo da vitrine —
//    o clique nunca "morre" e nenhum item é descartado em silêncio;
//  - o JSON do mapa é validado e tentado de novo (backoff curto); payload
//    inválido nunca fica em cache.
const TEMPLATE = `<script>
(function () {
  var MAP_URL = 'MAP_URL_AQUI';
  var ATTR = /^(utm_|fbclid|gclid|ttclid|discount)/;
  var KEY = 'main_attr';
  var TTL_DAYS = 30;
  var RETRY_MS = [0, 250, 600, 1200];
  var NATIVE_CHECKOUT = '/checkout';
  var busy = false;
  var DATA = null;
  var loading = null;

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function validMap(d) {
    return !!(d && typeof d.domain === 'string' && /^https?:\\/\\//.test(d.domain) &&
      d.map && typeof d.map === 'object');
  }

  function preconnect(href) {
    try {
      if (document.querySelector('link[rel="preconnect"][href="' + href + '"]')) { return; }
      var pc = document.createElement('link');
      pc.rel = 'preconnect';
      pc.href = href;
      document.head.appendChild(pc);
    } catch (e) {}
  }

  function fetchMapOnce() {
    return fetch(MAP_URL + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { return validMap(d) ? d : null; })
      .catch(function () { return null; });
  }

  function loadMap() {
    if (DATA) { return Promise.resolve(DATA); }
    if (loading) { return loading; }
    var i = 0;
    function attempt() {
      return (RETRY_MS[i] ? sleep(RETRY_MS[i]) : Promise.resolve())
        .then(fetchMapOnce)
        .then(function (d) {
          if (d) { DATA = d; preconnect(d.domain); return d; }
          i += 1;
          return i < RETRY_MS.length ? attempt() : null;
        });
    }
    loading = attempt().then(function (d) { loading = null; return d; });
    return loading;
  }
  loadMap();
  try { fetch('/cart.js', { credentials: 'same-origin', cache: 'no-store' }).catch(function () {}); } catch (e) {}

  try {
    var found = {};
    new URLSearchParams(location.search).forEach(function (v, k) {
      if (ATTR.test(k)) { found[k] = v; }
    });
    if (Object.keys(found).length) {
      localStorage.setItem(KEY, JSON.stringify({ ts: Date.now(), params: found }));
    }
  } catch (e) {}

  function qs() {
    try {
      var d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!d || (Date.now() - d.ts) / 86400000 > TTL_DAYS) { return ''; }
      var out = new URLSearchParams(d.params).toString();
      return out ? '?' + out : '';
    } catch (e) { return ''; }
  }

  function setBusy(on) {
    busy = on;
    try { document.documentElement.style.cursor = on ? 'wait' : ''; } catch (e) {}
  }
  window.addEventListener('pageshow', function () { setBusy(false); });

  function nativeCheckout() { window.location.href = NATIVE_CHECKOUT; }

  function normId(v) { return String(v || '').replace(/^gid:\\/\\/shopify\\/ProductVariant\\//, ''); }

  function resolveId(variantId, sku) {
    var id = DATA && DATA.map && DATA.map[normId(variantId)];
    if (id) { return id; }
    return /^\\d+$/.test(sku || '') ? sku : null;
  }

  function buildUrl(lines) {
    if (!DATA || !DATA.domain) { return null; }
    var g = {};
    var order = [];
    for (var k = 0; k < lines.length; k++) {
      var id = resolveId(lines[k].vid, lines[k].sku);
      if (!id) { console.warn('[Vinculo] item sem par mapeado:', lines[k].vid); return null; }
      if (!g[id]) { order.push(id); }
      g[id] = (g[id] || 0) + (lines[k].qty || 1);
    }
    if (!order.length) { return null; }
    var path = order.map(function (id) { return id + ':' + g[id]; }).join(',');
    // replace: mapping legado com barra final não pode virar "/cart//...".
    return DATA.domain.replace(/\\/+$/, '') + '/cart/' + path + qs();
  }

  function checkoutFromCart() {
    if (busy) { return; }
    setBusy(true);
    Promise.all([
      loadMap(),
      fetch('/cart.js', { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.json(); })
    ]).then(function (res) {
      var items = (res[1] && res[1].items) || [];
      if (!items.length) { nativeCheckout(); return; }
      var url = buildUrl(items.map(function (i) {
        return { vid: i.variant_id, sku: i.sku, qty: i.quantity };
      }));
      if (url) { window.location.href = url; return; }
      nativeCheckout();
    }).catch(function () { nativeCheckout(); });
  }

  function findVariant(btn) {
    var form = btn.closest('form');
    var el = form && form.querySelector('[name="id"], [name="variant_id"]');
    var vid = el && el.value;
    if (!vid) { vid = new URLSearchParams(location.search).get('variant'); }
    if (!vid && window.ShopifyAnalytics && window.ShopifyAnalytics.meta &&
        window.ShopifyAnalytics.meta.selectedVariantId) {
      vid = window.ShopifyAnalytics.meta.selectedVariantId;
    }
    return vid ? normId(vid) : null;
  }

  function buyNow(btn) {
    if (busy) { return; }
    var form = btn.closest('form');
    var qtyInput = (form && form.querySelector('[name="quantity"]')) || document.querySelector('input[name="quantity"]');
    var qty = qtyInput ? (parseInt(qtyInput.value, 10) || 1) : 1;
    var vid = findVariant(btn);
    setBusy(true);
    if (!vid) { nativeCheckout(); return; }
    loadMap().then(function () {
      var url = buildUrl([{ vid: vid, sku: '', qty: qty }]);
      if (url) { window.location.href = url; return; }
      return fetch('/cart/add.js', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ items: [{ id: Number(vid) || vid, quantity: qty }] })
      }).then(function () { nativeCheckout(); }, function () { nativeCheckout(); });
    }).catch(function () { nativeCheckout(); });
  }

  var CHECKOUT_SEL = [
    'button[name="checkout"]', 'input[name="checkout"]',
    'form[action="/checkout"] [type="submit"]',
    'a[href="/checkout"]', 'a[href*="/checkouts"]',
    '.checkout-button', '.cart__checkout', '.cart__checkout-button', '.cart__submit',
    '.cart-drawer__checkout', '.cart-drawer-checkout', '.drawer__checkout', '.drawer__checkout-button',
    '.upcart-checkout-button', '.moonbundle-cart-drawer-checkout',
    '[data-action="checkout"]', '[data-cart-checkout]', '[data-checkout-button]',
    '[name="goto_pp"]', '[name="goto_gc"]'
  ].join(',');
  var BUYNOW_SEL = '.shopify-payment-button__button, [data-shopify="payment-button"] button, .dynamic-checkout__button';

  window.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) { return; }
    var buy = t.closest(BUYNOW_SEL);
    if (buy) {
      e.preventDefault();
      e.stopImmediatePropagation();
      buyNow(buy);
      return;
    }
    if (t.closest(CHECKOUT_SEL)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      checkoutFromCart();
    }
  }, true);

  window.addEventListener('submit', function (e) {
    var f = e.target;
    var act = ((f && f.getAttribute && f.getAttribute('action')) || '').toLowerCase();
    var viaBtn = e.submitter && e.submitter.name === 'checkout';
    if (act.indexOf('/checkout') !== -1 || viaBtn) {
      e.preventDefault();
      e.stopImmediatePropagation();
      checkoutFromCart();
    }
  }, true);

  var origSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () {
    var act = (this.getAttribute('action') || '').toLowerCase();
    if (act.indexOf('/checkout') !== -1) {
      checkoutFromCart();
      return;
    }
    return origSubmit.call(this);
  };
})();
</script>`;
