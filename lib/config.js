// Settings: own fields (Settings › PayHere), falling back to the old WooCommerce PayHere plugin's saved settings,
// so the store keeps its merchant account without re-entering it. Secrets are never returned, logged or printed.
// Option names: PREFIX + field. The values live in the options table, set by the owner on the settings page.
const PREFIX = 'rpshop_payhere_';
const FIELDS = ['enabled', 'title', 'description', 'merchant_id', 'merchant_secret', 'sandbox'];
const opt = (f) => PREFIX + f;
const WC = 'woocommerce_payhere_settings';

function registerPage(rp) {
  rp.addSettingsPage('rpshop-payhere', {
    title: 'PayHere',
    parent: 'settings',
    description: 'PayHere payments for RP Shop. Leave the merchant fields empty to keep using the details saved by the old WooCommerce PayHere plugin. Notification address for your PayHere account: /rpshop-payhere/notify on this site.',
    sections: [
      {
        id: 'general',
        title: 'Payments',
        fields: [
          { key: opt('enabled'), label: 'Take payments with PayHere', type: 'checkbox', default: true },
          { key: opt('title'), label: 'Title at checkout', type: 'text', default: 'Credit / Debit Card (PayHere)' },
          { key: opt('description'), label: 'Description at checkout', type: 'textarea', default: 'Pay securely with Visa, Mastercard, Amex or a mobile wallet.' },
          { key: opt('sandbox'), label: 'Sandbox mode (test payments only)', type: 'checkbox', default: false },
        ],
      },
      {
        id: 'account',
        title: 'Merchant account',
        fields: [
          { key: opt('merchant_id'), label: 'Merchant ID', type: 'text' },
          { key: opt('merchant_secret'), label: 'Merchant secret', type: 'text', description: 'From PayHere › Settings › Domains & Credentials, for this site\'s domain.' },
        ],
      },
    ],
  });
}

const yes = (v) => v === true || v === 1 || v === '1' || v === 'yes' || v === 'on';

// Effective settings. `secret` stays inside this plugin's calls.
async function load(rp) {
  const own = {};
  // 6 fixed options, read only on checkout, pay and notify requests (not cached: one is the secret).
  for (const f of FIELDS) own[f] = await rp.getOption(opt(f));
  const wc = (await rp.getOption(WC)) || {};
  const ownAccount = !!(own.merchant_id && own.merchant_secret);
  return {
    enabled: own.enabled === null || own.enabled === undefined || own.enabled === '' ? wc.enabled !== 'no' : yes(own.enabled),
    title: String(own.title || wc.title || 'Credit / Debit Card (PayHere)'),
    description: String(own.description || wc.description || ''),
    merchant_id: String(ownAccount ? own.merchant_id : wc.merchant_id || '').trim(),
    secret: String(ownAccount ? own.merchant_secret : wc.secret || '').trim(),
    sandbox: own.sandbox === null || own.sandbox === undefined || own.sandbox === '' ? yes(wc.test_mode) : yes(own.sandbox),
    source: ownAccount ? 'settings' : wc.merchant_id ? 'woocommerce' : 'none',
  };
}

module.exports = { registerPage, load };
