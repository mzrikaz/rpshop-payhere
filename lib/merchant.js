// Settings: own fields (edited in Shop › Settings › Payments › PayHere, see settings-screen.js), falling back to the
// old WooCommerce PayHere plugin's saved settings, so the store keeps its merchant account without re-entering it.
// Secrets are never returned to rp-shop, logged or printed. Option names: PREFIX + field.
const PREFIX = 'rpshop_payhere_';
// payment_action 'sale' | 'authorization' (hold on card); app_id / app_secret: PayHere Business App for the capture API.
const FIELDS = ['enabled', 'title', 'description', 'merchant_id', 'merchant_secret', 'sandbox', 'onsite', 'image', 'payment_action', 'app_id', 'app_secret'];
const opt = (f) => PREFIX + f;
const WC = 'woocommerce_payhere_settings';

// Saved own values (no fallback), for the settings screen's checks. The secret only as set / not set.
async function own(rp) {
  const out = {};
  for (const f of FIELDS) out[f] = await rp.getOption(opt(f));
  out.secret_set = typeof out.merchant_secret === 'string' && out.merchant_secret.trim() !== '';
  out.app_secret_set = typeof out.app_secret === 'string' && out.app_secret.trim() !== '';
  delete out.merchant_secret;
  delete out.app_secret;
  return out;
}

// Writes the given fields (already checked by settings-screen.js). Bounded: at most the FIELDS.
async function saveOwn(rp, values) {
  // Later reads in this same request (rp-shop re-reads the gateway list after a save) must see the new values.
  last = { id: null, value: null };
  try {
    for (const f of FIELDS) {
      if (Object.prototype.hasOwnProperty.call(values, f)) await rp.updateOption(opt(f), values[f]);
    }
  } finally {
    last = { id: null, value: null };
  }
}

// WordPress stores option arrays as PHP-serialized text (a:N:{s:..}). Parses strings and arrays of strings/ints/bools;
// anything else returns null. Byte-based: lengths in the text are bytes, not characters. Bounded: 200 entries, 20000 chars.
function utf8(str) {
  const out = [];
  for (const ch of String(str)) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return out;
}
function decodeBytes(bytes) {
  const pct = bytes.map((x) => '%' + x.toString(16).padStart(2, '0')).join('');
  try { return decodeURIComponent(pct); } catch (e) { return bytes.map((x) => String.fromCharCode(x)).join(''); }
}
function unserialize(text) {
  if (typeof text !== 'string' || text.length > 20000) return null;
  const b = utf8(text);
  let p = 0;
  let budget = 401;
  const readUntil = (ch) => {
    const s = p;
    while (p < b.length && b[p] !== ch) p++;
    if (p >= b.length) throw new Error('bad');
    const out = decodeBytes(b.slice(s, p));
    p++;
    return out;
  };
  // Every delimiter is checked: misaligned or foreign input fails (null) instead of parsing garbage.
  const expect = (c) => {
    if (b[p] !== c) throw new Error('bad');
    p++;
  };
  const count = () => {
    const s = readUntil(58);
    if (!/^\d{1,6}$/.test(s)) throw new Error('bad');
    return Number(s);
  };
  const SCALAR = { b: /^[01]$/, i: /^-?\d{1,20}$/, d: /^-?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$|^-?INF$|^NAN$/ };
  const val = () => {
    if (--budget < 0 || p >= b.length) throw new Error('bad');
    const t = String.fromCharCode(b[p]);
    p++;
    if (t === 'N') {
      expect(59);
      return null;
    }
    expect(58);
    if (SCALAR[t]) {
      const v = readUntil(59);
      if (!SCALAR[t].test(v)) throw new Error('bad');
      return v;
    }
    if (t === 's') {
      const len = count();
      expect(34);
      if (p + len > b.length) throw new Error('bad');
      const v = decodeBytes(b.slice(p, p + len));
      p += len;
      expect(34);
      expect(59);
      return v;
    }
    if (t === 'a') {
      const n = count();
      if (n > 200) throw new Error('bad');
      expect(123);
      // No prototype: a "__proto__" key stays a plain key.
      const out = Object.create(null);
      for (let i = 0; i < n; i++) {
        const kt = String.fromCharCode(b[p]);
        if (kt !== 's' && kt !== 'i') throw new Error('bad');
        const k = val();
        out[String(k)] = val();
      }
      expect(125);
      return out;
    }
    throw new Error('bad');
  };
  try {
    const v = val();
    if (p !== b.length) return null;
    return v && typeof v === 'object' ? v : null;
  } catch (e) {
    return null;
  }
}

// Only text or numbers count as a value (a nested array in old data must not throw on String()).
const str = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const yes = (v) => v === true || v === 1 || v === '1' || v === 'yes' || v === 'on';

const URL_RE = /^https:\/\/[^\s"'<>\\\x00-\x1f\x7f]{1,500}$/;
const PATH_RE = /^\/wp-content\/[^\s"'<>\\\x00-\x1f\x7f?#]{1,480}$/;
// The old plugin saved the image as a full address on the old WordPress host. Files under /wp-content/ were
// copied to this site, so only the path is kept (served from here: no third-party request at checkout).
function oldImage(url) {
  const m = /^https?:\/\/[^/\s]+(\/[^\s]*)$/.exec(String(url || ''));
  return m && PATH_RE.test(m[1]) && !/\.\.|%2e/i.test(m[1]) ? m[1] : null;
}
function imageOf(own, old) {
  if (own === 'none') return null;
  if (/^[1-9]\d{0,9}$/.test(own)) return Number(own);
  if (URL_RE.test(own)) return own;
  return oldImage(old);
}
const MERCHANT_RE = /^[A-Za-z0-9]{1,20}$/;

// Effective settings. `secret` stays inside this plugin's calls.
// pending (optional): values about to be saved, laid over the stored ones (settings-screen.js checks the result).
// Without pending, one read per request (gateway list, script and payment form each ask): the last request's
// result only, replaced by the next request; never shared across requests.
let last = { id: null, value: null };
async function load(rp, pending) {
  const rid = ((rp.request && rp.request()) || {}).id || null;
  if (!pending && rid && last.id === rid) return last.value;
  const value = read(rp, pending);
  if (!pending && rid) last = { id: rid, value };
  try {
    return await value;
  } catch (e) {
    if (last.value === value) last = { id: null, value: null };
    throw e;
  }
}

async function read(rp, pending) {
  const own = {};
  // 11 fixed options (+ the old one below), read only on checkout, pay and notify requests (not cached: one is the secret).
  for (const f of FIELDS) own[f] = await rp.getOption(opt(f));
  if (pending && typeof pending === 'object') {
    for (const f of FIELDS) if (Object.prototype.hasOwnProperty.call(pending, f)) own[f] = pending[f];
  }
  // The old plugin's option: serialized text (WordPress format) or, if the core already decoded it, an object.
  const raw = await rp.getOption(WC);
  const old = (typeof raw === 'string' ? unserialize(raw) : raw && typeof raw === 'object' ? raw : null) || {};
  // Keys as the WooCommerce PayHere plugin 2.4.6 saved them (GatewayUtilities::get_form_fields); older versions
  // misspelled merchant_id as mechant_id. banner_image: the gateway image's address.
  const wc = { enabled: str(old.enabled), title: str(old.title), description: str(old.description), merchant_id: [str(old.merchant_id).trim(), str(old.mechant_id).trim()].find((x) => MERCHANT_RE.test(x)) || '', secret: str(old.merchant_secret) || str(old.secret), test_mode: str(old.test_mode), onsite: str(old.onsite_checkout), image: str(old.banner_image).trim(), payment_action: str(old.payment_action), app_id: str(old.app_id).trim(), app_secret: str(old.app_secret).trim() };
  const unset = (v) => v === null || v === undefined || v === '';
  const ownId = str(own.merchant_id).trim();
  const ownSecret = str(own.merchant_secret).trim();
  const ownAccount = !!(ownId && ownSecret);
  // The capture app: both own values, else both old ones (never one of each).
  const ownApp = !!(str(own.app_id).trim() && str(own.app_secret).trim());
  // Old values are used only when they look right (the Basic header is built from ASCII).
  const wcApp = /^[A-Za-z0-9]{4,64}$/.test(wc.app_id) && /^[\x21-\x7e]{8,200}$/.test(wc.app_secret);
  const action = str(own.payment_action) || wc.payment_action;
  return {
    // Never saved: the old plugin's choice; no old plugin either: off until set up.
    enabled: own.enabled === null || own.enabled === undefined || own.enabled === '' ? (wc.enabled ? wc.enabled !== 'no' : false) : yes(own.enabled),
    title: str(own.title) || wc.title || 'Credit / Debit Card (PayHere)',
    description: str(own.description) || wc.description,
    merchant_id: ownAccount ? ownId : wc.merchant_id.trim(),
    secret: ownAccount ? ownSecret : wc.secret.trim(),
    sandbox: own.sandbox === null || own.sandbox === undefined || own.sandbox === '' ? yes(wc.test_mode) : yes(own.sandbox),
    // Not saved yet: the old plugin's choice if it had one, else on (the owner chose on-site checkout).
    onsite: unset(own.onsite) ? wc.onsite !== 'no' : yes(own.onsite),
    // Media ID (the image field), an address, 'none' (removed on purpose), or never set: the old plugin's banner_image.
    image: imageOf(str(own.image), wc.image),
    source: ownAccount ? 'settings' : wc.merchant_id.trim() ? 'woocommerce' : 'none',
    // Hold on card: authorize at checkout, capture from the order screen.
    authorize: action === 'authorization',
    app_id: ownApp ? str(own.app_id).trim() : wcApp ? wc.app_id : '',
    app_secret: ownApp ? str(own.app_secret).trim() : wcApp ? wc.app_secret : '',
  };
}

module.exports = { load, own, saveOwn, FIELDS };
