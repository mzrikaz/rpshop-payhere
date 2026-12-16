// PayHere Checkout API for RP Shop: the payment form (hash signed on the server; on-site popup or redirect) and the
// notify webhook (md5sig checked in constant time), reported to RP Shop through its public actions.
// merchant.js, not config.js: the installer treats config.js as a private settings file and never updates it.
const config = require('./merchant.js');
const { md5 } = require('./md5.js');

const ID = 'payhere';
// Must equal this plugin's folder name: RP Shop trusts payment actions only from the gateway's own plugin.
const SLUG = 'rpshop-payhere';
const NOTIFY_PATH = '/rpshop-payhere/notify';
const CURRENCIES = ['LKR', 'USD', 'GBP', 'EUR', 'AUD'];
const AMOUNT_RE = /^\d{1,9}\.\d{2}$/;
// The old WooCommerce plugin's fee name for bank offers (kept so reports read the same).
const DISCOUNT_LABEL = 'PayHere Payment Gateway Discount';
const ORDER_PAY = /^\/checkout\/order-pay\/\d{1,10}\/?$/;

async function md5Upper(rp, text) {
  try {
    const v = await rp.hash('md5', text);
    if (typeof v === 'string' && /^[0-9a-f]{32}$/i.test(v)) return v.toUpperCase();
  } catch (e) {
    // the core may not offer md5: fall back to the bundled implementation
  }
  return md5(text).toUpperCase();
}

// Known answer check of the bundled MD5 before money depends on it.
const selfTestOk = () => md5('abc') === '900150983cd24fb0d6963f7d28e17f72' && md5('') === 'd41d8cd98f00b204e9800998ecf8427e';

const home = (rp) => String((((rp.context() || {}).site || {}).url) || '/').replace(/\/?$/, '/');
const cut = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);

// The gateway image: media ID -> {url, alt} from the media library (cached 1 hour; missing image: null).
async function image(rp, ref) {
  if (!ref) return null;
  if (typeof ref === 'string') return { url: ref, alt: '' };
  const key = 'img-' + ref;
  try {
    const hit = await rp.cache.get(key, SLUG);
    if (hit && typeof hit === 'object') return hit.url ? hit : null;
  } catch (e) {
    // cache unavailable: look it up
  }
  let out = { url: '', alt: '' };
  try {
    const m = await rp.api('GET', '/wp/v2/media/' + ref);
    const src = String((m && m.source_url) || '');
    if (/^(https:\/\/|\/(?![/\\]))[^\s"'<>\\]{1,500}$/.test(src)) out = { url: src, alt: cut(m.alt_text, 120) };
  } catch (e) {
    out = { url: '', alt: '' };
  }
  try {
    await rp.cache.set(key, out, { group: SLUG, ttl: 3600 });
  } catch (e) {
    // not cached: looked up again next time
  }
  return out.url ? out : null;
}

async function form(rp, payload) {
  const c = await config.load(rp);
  const e = rp.esc;
  if (!c.enabled || !c.merchant_id || !c.secret || !selfTestOk()) return '';
  const currency = String(payload.currency || '').toUpperCase();
  const amount = String(payload.amount || '');
  if (!CURRENCIES.includes(currency) || !AMOUNT_RE.test(amount)) {
    await rp.log('order #' + Number(payload.order_id) + ': PayHere can\'t take ' + currency + ' ' + amount, 'error');
    return '';
  }
  const orderId = String(Number(payload.order_id));
  const hash = await md5Upper(rp, c.merchant_id + orderId + amount + currency + (await md5Upper(rp, c.secret)));
  const cu = payload.customer || {};
  const dl = payload.delivery || {};
  const fields = {
    merchant_id: c.merchant_id,
    return_url: payload.return_url,
    cancel_url: payload.cancel_url,
    notify_url: home(rp) + NOTIFY_PATH.slice(1),
    order_id: orderId,
    items: cut(payload.items || 'Order ' + orderId, 250),
    currency,
    amount,
    first_name: cut(cu.first_name, 100),
    last_name: cut(cu.last_name, 100),
    email: cut(cu.email, 190),
    phone: cut(cu.phone, 40),
    address: cut(cu.address, 250),
    city: cut(cu.city, 100),
    country: cut(cu.country, 60),
    delivery_address: cut(dl.address, 250),
    delivery_city: cut(dl.city, 100),
    delivery_country: cut(dl.country, 60),
    custom_1: cut(payload.order_key, 64),
    hash,
  };
  // Line items as the old plugin sent them (at most 10; informational for PayHere, not part of the hash).
  (Array.isArray(payload.lines) ? payload.lines : []).slice(0, 10).forEach((l, i) => {
    const n = i + 1;
    if (!l || !AMOUNT_RE.test(String(l.unit))) return;
    fields['item_name_' + n] = cut(l.name, 100);
    fields['item_number_' + n] = String(Number(l.product_id) || 0);
    fields['amount_' + n] = String(l.unit);
    fields['quantity_' + n] = String(Math.max(1, Number(l.qty) || 1));
  });
  // Hold on card: PayHere's authorize endpoint (same fields and hash); the notify then says status 3.
  const action = (c.sandbox ? 'https://sandbox.payhere.lk' : 'https://www.payhere.lk') + (c.authorize ? '/pay/authorize' : '/pay/checkout');
  const hidden = Object.entries(fields).map(([k, v]) => '<input type="hidden" name="' + e(k) + '" value="' + e(String(v)) + '">').join('');
  // On-site: assets/popup.js opens PayHere's window and falls back to this form's normal submit.
  // Redirect: data-rps-autosubmit, RP Shop's checkout script submits it. Without JavaScript the button does either way.
  const mode = c.onsite ? ' data-rpsph-popup data-rpsph-sandbox="' + (c.sandbox ? '1' : '0') + '" data-rpsph-authorize="' + (c.authorize ? '1' : '0') + '"' : ' data-rps-autosubmit';
  const intro = c.onsite ? 'The secure PayHere payment window opens on this page. You can pay by card or wallet.' : 'You will be taken to PayHere to pay securely by card or wallet.';
  return '<form class="rps-gateway-form" method="post" action="' + e(action) + '"' + mode + '>' + hidden +
    (c.sandbox ? '<p class="rps-notice">' + e('Sandbox mode: this is a test payment.') + '</p>' : '') +
    '<p>' + e(intro) + '</p><p class="rpsph-status" role="status" aria-live="polite"></p><button type="submit" class="rps-submit">' + e('Pay now with PayHere') + '</button></form>';
}

async function notify(rp, req) {
  const p = req.post || req.params || {};
  const c = await config.load(rp);
  const ok = { status: 200, headers: { 'Content-Type': 'text/plain' }, body: 'OK' };
  if (!c.merchant_id || !c.secret || !selfTestOk()) {
    await rp.log('PayHere notify received but the merchant account is not set up', 'error');
    return { status: 503, headers: { 'Content-Type': 'text/plain' }, body: 'Not configured' };
  }
  const merchant = String(p.merchant_id || '');
  const orderId = String(p.order_id || '');
  const amount = String(p.payhere_amount || '');
  const currency = String(p.payhere_currency || '');
  const code = String(p.status_code || '');
  const expected = await md5Upper(rp, merchant + orderId + amount + currency + code + (await md5Upper(rp, c.secret)));
  if (merchant !== c.merchant_id || !/^\d{1,12}$/.test(orderId) || !(await rp.safeEqual(expected, String(p.md5sig || '').toUpperCase()))) {
    // Only rejected calls are limited: real PayHere notifications always pass.
    const rl = await rp.rateLimit('rpsph-notify-bad:' + String((rp.request() || {}).ip || 'unknown'), 30, 600);
    if (rl && rl.allowed === false) return { status: 429, headers: { 'Content-Type': 'text/plain' }, body: 'Too many requests' };
    await rp.log('PayHere notify rejected: bad signature or merchant (order ' + orderId.replace(/\D/g, '').slice(0, 12) + ')', 'warning');
    return { status: 400, headers: { 'Content-Type': 'text/plain' }, body: 'Bad signature' };
  }
  try {
    await report(rp, p, orderId, amount, currency, code);
  } catch (e) {
    // RP Shop queues busy orders itself; an error here is unexpected. Answer an error (PayHere may send it again).
    await rp.log('PayHere notify for order #' + Number(orderId) + ' not processed: ' + String((e && e.message) || e).slice(0, 200), 'warning');
    return { status: 503, headers: { 'Content-Type': 'text/plain', 'Retry-After': '30' }, body: 'Busy' };
  }
  return ok;
}

// A verified notification, reported to RP Shop.
async function report(rp, p, orderId, amount, currency, code) {
  const base = { gateway: ID, order_id: Number(orderId), order_key: String(p.custom_1 || ''), transaction_id: cut(p.payment_id, 100), message: cut(p.status_message, 200) };
  if (code === '2') {
    // captured_amount < payhere_amount: a bank offer; RP Shop adds the discount line (outside the signature, so
    // it can only lower the total, never raise it, and RP Shop ignores anything not smaller than the amount).
    const captured = String(p.captured_amount || '');
    await rp.doAction('rpshop_payment_complete', { ...base, amount, currency, captured_amount: AMOUNT_RE.test(captured) ? captured : '', discount_label: DISCOUNT_LABEL });
  } else if (code === '3') {
    // Authorized (hold on card): RP Shop keeps the token to capture later from the order screen.
    const token = String(p.authorization_token || '');
    if (!/^[A-Za-z0-9._~+/=-]{8,250}$/.test(token)) {
      await rp.log('PayHere authorization for order #' + Number(orderId) + ' has no usable token', 'warning');
    }
    await rp.doAction('rpshop_payment_authorized', { ...base, amount, currency, authorization_token: token });
  } else if (code === '0') {
    await rp.doAction('rpshop_payment_pending', base);
  } else if (code === '-1' || code === '-2') {
    await rp.doAction('rpshop_payment_failed', { ...base, status: code === '-1' ? 'cancelled' : 'failed', reason: base.message || (code === '-1' ? 'Payment cancelled.' : 'Payment failed.') });
  } else if (code === '-3') {
    await rp.notifyAdmins('PayHere chargeback', 'PayHere reported a chargeback for order #' + Number(orderId) + '. Check it in your PayHere account.', '', SLUG);
  } else {
    await rp.log('PayHere notify for order #' + Number(orderId) + ' with unhandled status ' + code.replace(/[^\d-]/g, '').slice(0, 4), 'warning');
  }
}

function register(rp) {
  rp.addFilter('rpshop_payment_gateways', async (list) => {
    const c = await config.load(rp);
    // Always listed, so Shop › Settings › Payments can set it up; customers see it only when on and set up.
    // Listed even when turned off (enabled: false), so notifications for earlier orders are still accepted.
    // Icon alt: the image's own alt text from the media library (the owner chooses the picture).
    const ready = !!(c.merchant_id && c.secret);
    // Capture from the order screen only with the Business App details.
    const supports = c.app_id && c.app_secret ? ['capture'] : [];
    return [].concat(list || [], { id: ID, title: c.title, description: c.description, plugin: SLUG, enabled: !!c.enabled && ready, icon: await image(rp, c.image), currencies: CURRENCIES, supports });
  });
  require('./settings-screen.js').register(rp, image, (r) => home(r) + NOTIFY_PATH.slice(1));
  require('./capture.js').register(rp);
  rp.addFilter('rpshop_payment_form', async (html, payload) => (payload && payload.gateway === ID ? form(rp, payload) : html), 10, 2);
  // Server-to-server from PayHere: no visitor cookies; trust comes from md5sig only.
  rp.registerPage(NOTIFY_PATH, (req) => notify(rp, req), ['POST'], { csrf: false });

  // The popup script only on RP Shop's order-pay page, and only when on-site checkout is on.
  rp.addAction('rp_enqueue_scripts', async () => {
    if (!ORDER_PAY.test(String((rp.request() || {}).path || ''))) return;
    const c = await config.load(rp);
    if (c.enabled && c.onsite) rp.enqueueScript('rpshop-payhere-popup', 'assets/popup.js', { strategy: 'defer' });
  });

  rp.registerAiTool('rpshop_payhere_status', {
    description: 'PayHere set-up check for RP Shop: enabled, sandbox, on-site checkout, where the merchant details come from, notify address. No secrets.',
    risk: 'read',
    ability: 'site',
    inputSchema: { type: 'object', properties: {} },
  }, async () => {
    const c = await config.load(rp);
    return { enabled: c.enabled, sandbox: c.sandbox, onsite_checkout: c.onsite, payment_action: c.authorize ? 'authorization' : 'sale', capture_app_set: !!(c.app_id && c.app_secret), image_set: !!c.image, merchant_id_set: !!c.merchant_id, secret_set: !!c.secret, details_from: c.source, md5_ok: selfTestOk(), notify_url: home(rp) + NOTIFY_PATH.slice(1) };
  });
}

module.exports = { register };
