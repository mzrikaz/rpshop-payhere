// Capture of a held (authorized) PayHere payment, asked by RP Shop's order screen (filter rpshop_gateway_capture,
// rp-shop AGENTS.md). Server to server: OAuth token from the Business App (app_id:app_secret), then the capture API.
// As the WooCommerce PayHere plugin: capture once, amount up to the authorized one. Never logs tokens or secrets.
const config = require('./merchant.js');

const ID = 'payhere';
const SHOP = 'rp-shop';
const AMOUNT_RE = /^\d{1,9}\.\d{2}$/;
const TOKEN_RE = /^[A-Za-z0-9._~+/=-]{8,250}$/;
const ACCESS_RE = /^[A-Za-z0-9._~+/=-]{8,2000}$/;
// The old WooCommerce plugin's fee name is for bank offers; a smaller capture gets its own line.
const NOT_CAPTURED = 'Not captured';

// No btoa or Buffer in the sandbox. Input is printable ASCII (validated on save).
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64(s) {
  let out = '';
  for (let i = 0; i < s.length; i += 3) {
    const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), c = s.charCodeAt(i + 2);
    const n = (a << 16) | ((b || 0) << 8) | (c || 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < s.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < s.length ? B64[n & 63] : '=');
  }
  return out;
}

const cents = (v) => Math.round(Number(v) * 100);
const text = (v, n) => String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);
const json = (r) => {
  if (!r) return null;
  if (r.json && typeof r.json === 'object') return r.json;
  if (r.body && typeof r.body === 'object') return r.body;
  try { return JSON.parse(String(r.body || '')); } catch (e) { return null; }
};

async function capture(rp, info) {
  const fail = (message) => ({ handled: true, ok: false, message });
  const c = await config.load(rp);
  if (!c.app_id || !c.app_secret) return fail('Add the PayHere app ID and secret in Shop › Settings › Payments › PayHere, or capture it in your PayHere account.');
  const i = info && typeof info === 'object' ? info : {};
  const amount = String(i.amount || '');
  const auth = String(i.auth_amount || '');
  const token = String(i.authorization_token || '');
  const orderId = Number(i.order_id) || 0;
  if (!orderId || !AMOUNT_RE.test(amount) || !AMOUNT_RE.test(auth) || !TOKEN_RE.test(token)) return fail('The order\'s authorization details are incomplete.');
  if (cents(amount) <= 0 || cents(amount) > cents(auth)) return fail('The amount must be more than 0 and at most the authorized amount.');

  const host = c.sandbox ? 'https://sandbox.payhere.lk' : 'https://www.payhere.lk';
  let r;
  try {
    r = await rp.http('POST', host + '/merchant/v1/oauth/token', {
      headers: { Authorization: 'Basic ' + base64(c.app_id + ':' + c.app_secret), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
      timeout: 20,
    });
  } catch (e) {
    await rp.log('PayHere capture for order #' + orderId + ': token request failed (' + text(e && e.message, 150) + ')', 'error');
    return fail('PayHere could not be reached. Try again in a minute.');
  }
  const t = json(r) || {};
  const access = String(t.access_token || '');
  if (!r || Number(r.status) !== 200 || !ACCESS_RE.test(access)) {
    await rp.log('PayHere capture for order #' + orderId + ': app sign-in refused (HTTP ' + Number(r && r.status) + ')', 'error');
    return fail('PayHere refused the app details. Check the app ID and secret, and that the app may capture payments.');
  }

  try {
    r = await rp.http('POST', host + '/merchant/v1/payment/capture', {
      headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
      body: JSON.stringify({ deduction_details: 'Capture Payment for Order : #' + orderId, amount: Number(amount), authorization_token: token }),
      timeout: 30,
    });
  } catch (e) {
    // The outcome is unknown: the payment may have been captured. Staff must look before trying again.
    await rp.log('PayHere capture for order #' + orderId + ': no answer (' + text(e && e.message, 150) + ')', 'error');
    return { handled: true, ok: false, unknown: true, message: 'No answer from PayHere.' };
  }
  if (!r || Number(r.status) >= 500 || !json(r)) {
    // A server error or unreadable answer: the capture may have happened.
    await rp.log('PayHere capture for order #' + orderId + ': unclear answer (HTTP ' + Number(r && r.status) + ')', 'error');
    return { handled: true, ok: false, unknown: true, message: 'Unclear answer from PayHere.' };
  }
  const b = json(r) || {};
  const d = b.data && typeof b.data === 'object' ? b.data : {};
  if (!(String(b.status) === '1' && String(d.status_code) === '2')) {
    const why = text(b.msg || b.error_description || d.status_message, 200);
    await rp.log('PayHere capture for order #' + orderId + ' refused (HTTP ' + Number(r && r.status) + '): ' + why, 'warning');
    return fail(why || 'PayHere did not capture the payment.');
  }

  const paymentId = text(d.payment_id, 100) || text(i.transaction_id, 100);
  const capturedRaw = String(d.captured_amount === undefined ? amount : d.captured_amount);
  const captured = /^\d{1,9}(\.\d{1,2})?$/.test(capturedRaw) ? (cents(capturedRaw) / 100).toFixed(2) : amount;
  const msg = text(d.status_message || b.msg, 200);
  // RP Shop records payhere_capture_date / payhere_capture_amount from the result (this plugin can't write orders).
  // The order total stays the signed one; a smaller capture becomes a "Not captured" line in RP Shop.
  const total = String(i.total || auth);
  const full = AMOUNT_RE.test(total) ? total : auth;
  const smaller = cents(captured) < cents(full);
  try {
    await rp.doAction('rpshop_payment_complete', {
      gateway: ID, order_id: orderId, order_key: String(i.order_key || ''), transaction_id: paymentId,
      amount: full, currency: String(i.currency || ''), message: msg,
      captured_amount: smaller ? captured : '', discount_label: smaller ? NOT_CAPTURED : '', partial_capture: smaller ? '1' : '',
    });
  } catch (e) {
    // PayHere took the money: still a success. rp-shop sees the order not moved on and tells the admins.
    await rp.log('PayHere capture for order #' + orderId + ' done; order update failed: ' + text(e && e.message, 200), 'error');
  }
  return { handled: true, ok: true, message: msg, captured_amount: captured };
}

function register(rp) {
  rp.addFilter('rpshop_gateway_capture', async (result, gatewayId, info) => {
    if (gatewayId !== ID) return result;
    if ((rp.context() || {}).fired_by !== SHOP) {
      await rp.log('PayHere capture refused: not asked by ' + SHOP, 'warning');
      return { handled: true, ok: false, message: 'Not allowed.' };
    }
    if (!(await rp.currentUserCan('edit_shop_orders'))) return { handled: true, ok: false, message: 'You are not allowed to capture payments.' };
    return capture(rp, info);
  }, 10, 3);
}

module.exports = { register, base64 };
