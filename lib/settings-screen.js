// PayHere's fields in RP Shop's Shop › Settings › Payments (rp-shop's gateway settings contract, rp-shop AGENTS.md).
// rp-shop draws the form; this plugin checks and saves its own options. Only rp-shop may ask it to save.
// The merchant secret is never sent to rp-shop: only whether one is saved.
const config = require('./merchant.js');

const ID = 'payhere';
const SHOP = 'rp-shop';
const ID_RE = /^[A-Za-z0-9]{1,20}$/;
const MEDIA_RE = /^[1-9]\d{0,9}$/;
const APP_RE = /^[A-Za-z0-9]{4,64}$/;

const text = (v, max) => String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const multiline = (v, max) => String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
const bool = (v) => (v === '1' ? '1' : '0');

function register(rp, imageOf, notifyUrl) {
  rp.addFilter('rpshop_gateway_settings', async (list) => {
    const c = await config.load(rp);
    const mine = await config.own(rp);
    const img = await imageOf(rp, c.image);
    const fields = [
      { key: 'enabled', label: 'Enable PayHere', type: 'checkbox', value: c.enabled ? '1' : '0', description: 'Customers can pay by card or mobile wallet through PayHere.' },
      { key: 'title', label: 'Title', type: 'text', value: c.title, description: 'The name customers see at checkout.' },
      { key: 'description', label: 'Description', type: 'textarea', value: c.description, description: 'Shown under the title at checkout.' },
      // An image given as an address (the old plugin's banner_image) shows as the preview with an empty ID;
      // saving keeps it unless "Remove image" is ticked (see save).
      { key: 'image', label: 'Image', type: 'image', value: typeof c.image === 'number' ? String(c.image) : '', preview: img ? img.url : '', description: typeof c.image === 'string' ? 'Now the image from the old WooCommerce PayHere settings. Choose an image to replace it.' : 'For example a Visa and Mastercard banner, shown at checkout. Empty: none.' },
    ].concat(typeof c.image === 'string' ? [{ key: 'image_clear', label: 'Remove image', type: 'checkbox', value: '0', description: 'Show no image at checkout.' }] : [], [
      { key: 'sandbox', label: 'Sandbox mode', type: 'checkbox', value: c.sandbox ? '1' : '0', description: 'Test payments only, with a PayHere sandbox account. Turn off to take real payments.' },
      { key: 'onsite', label: 'On-site checkout', type: 'checkbox', value: c.onsite ? '1' : '0', description: 'The PayHere payment window opens over your page (loads PayHere\'s script on the payment step only). Off, or without JavaScript: customers go to the PayHere page.' },
      { key: 'merchant_id', label: 'Merchant ID', type: 'text', value: c.merchant_id, description: (c.source === 'woocommerce' ? 'Now taken from the old WooCommerce PayHere settings. ' : 'From your PayHere account. ') + 'Empty: the old WooCommerce PayHere details are used, if there are any.' },
      { key: 'merchant_secret', label: 'Merchant secret', type: 'password', set: mine.secret_set || c.source === 'woocommerce', description: 'From PayHere › Settings › Domains & Credentials, for this site\'s domain. Notify address for PayHere: ' + notifyUrl(rp) },
      { key: 'payment_action', label: 'Payment action', type: 'select', value: c.authorize ? 'authorization' : 'sale', options: { sale: 'Sale: take the payment at checkout', authorization: 'Authorize: hold the amount on the card, capture it later' }, description: 'Authorize puts orders in Payment authorized. Capture them from the order screen (needs the app details below) or in your PayHere account. Your PayHere account must have authorization turned on.' },
      { key: 'app_id', label: 'App ID', type: 'text', value: c.app_id, description: 'For capturing held payments: create an app in PayHere › Settings › API Keys with the Payment Capture permission (allow this site\'s domain).' },
      { key: 'app_secret', label: 'App secret', type: 'password', set: !!c.app_secret, description: 'The secret of that app.' },
    ]);
    return [].concat(list || [], { gateway: ID, fields });
  });

  rp.addFilter('rpshop_gateway_settings_save', async (result, gatewayId, values) => {
    if (gatewayId !== ID) return result;
    // Only RP Shop's settings screen may change these settings.
    if ((rp.context() || {}).fired_by !== SHOP) {
      await rp.log('PayHere settings save refused: not asked by ' + SHOP, 'warning');
      return { handled: true, errors: ['Not allowed.'] };
    }
    // Owner's decision: only administrators change the PayHere settings (rp-shop checks too; listeners run as the user).
    if (!(await rp.currentUserCan('manage_options'))) return { handled: true, errors: ['Only administrators can change payment methods.'] };
    const v = values && typeof values === 'object' ? values : {};
    const has = (k) => Object.prototype.hasOwnProperty.call(v, k);
    const errors = [];
    const out = {};
    if (has('enabled')) out.enabled = bool(v.enabled);
    if (has('sandbox')) out.sandbox = bool(v.sandbox);
    if (has('onsite')) out.onsite = bool(v.onsite);
    if (has('title')) {
      out.title = text(v.title, 100);
      if (!out.title) errors.push('Enter a title.');
    }
    if (has('description')) out.description = multiline(v.description, 500);
    const c = await config.load(rp);
    const mine = await config.own(rp);
    // Stored image values: media ID, 'none' (removed on purpose), or unset (the old plugin's banner_image is used).
    if (has('image')) {
      out.image = text(v.image, 12);
      if (out.image && !MEDIA_RE.test(out.image)) errors.push('Choose the image again.');
      // Empty while the image is an address: the screen could not show it as an ID, so keep it. Empty otherwise: none.
      if (!out.image) {
        if (typeof c.image === 'string') delete out.image;
        else out.image = 'none';
      }
    }
    if (has('image_clear') && v.image_clear === '1' && !(out.image && MEDIA_RE.test(out.image))) out.image = 'none';
    const secret = has('merchant_secret') ? text(v.merchant_secret, 200) : '';
    if (secret) {
      if (!/^[\x21-\x7e]{8,200}$/.test(secret)) errors.push('The merchant secret looks wrong: copy it again from your PayHere account.');
      else out.merchant_secret = secret;
    }
    if (has('merchant_id')) {
      out.merchant_id = text(v.merchant_id, 20);
      if (out.merchant_id && !ID_RE.test(out.merchant_id)) errors.push('The merchant ID has only letters and numbers.');
      // A new ID needs its own secret: an old secret with a new ID would make every payment fail.
      // Empty ID: falls back to the old WooCommerce details (config.load), no secret needed.
      if (out.merchant_id && out.merchant_id !== c.merchant_id && !secret && !(mine.secret_set && String(mine.merchant_id || '') === out.merchant_id)) errors.push('Enter the merchant secret for the new merchant ID.');
      // Cleared ID: the saved secret goes too (it belonged to that ID).
      if (!out.merchant_id) {
        if (secret) errors.push('Enter the merchant ID for this secret.');
        else out.merchant_secret = '';
      }
    }
    if (secret && !has('merchant_id')) errors.push('Save the secret together with the merchant ID.');
    if (has('payment_action')) {
      out.payment_action = String(v.payment_action || '');
      if (out.payment_action !== 'sale' && out.payment_action !== 'authorization') errors.push('Choose a payment action from the list.');
    }
    // The capture app, with the same rules as the merchant account.
    const appSecret = has('app_secret') ? text(v.app_secret, 200) : '';
    if (appSecret) {
      if (!/^[\x21-\x7e]{8,200}$/.test(appSecret)) errors.push('The app secret looks wrong: copy it again from your PayHere account.');
      else out.app_secret = appSecret;
    }
    if (has('app_id')) {
      out.app_id = text(v.app_id, 64);
      if (out.app_id && !APP_RE.test(out.app_id)) errors.push('The app ID has only letters and numbers.');
      if (out.app_id && out.app_id !== c.app_id && !appSecret && !(mine.app_secret_set && String(mine.app_id || '') === out.app_id)) errors.push('Enter the app secret for the new app ID.');
      if (!out.app_id) {
        if (appSecret) errors.push('Enter the app ID for this secret.');
        else out.app_secret = '';
      }
    }
    if (appSecret && !has('app_id')) errors.push('Save the app secret together with the app ID.');
    if (out.enabled === '1' && !errors.length) {
      // Turning on needs a merchant ID and a secret that will really be used (as config.load picks them).
      const after = await config.load(rp, out);
      if (!(after.merchant_id && after.secret)) errors.push('Add the merchant ID and secret first (Manage), then turn PayHere on.');
    }
    if (errors.length) return { handled: true, errors };
    const after = await config.load(rp, out);
    await config.saveOwn(rp, out);
    // A changed merchant account decides where payments go: always tell the administrators (never the secret).
    const secretChanged = (secret && after.source === 'settings') || (out.merchant_secret === '' && mine.secret_set);
    // The app can capture held payments: a change is worth the same notice.
    const appChanged = after.app_id !== c.app_id || !!appSecret || (out.app_secret === '' && mine.app_secret_set);
    if (appChanged) {
      const u = (rp.context() || {}).user || {};
      try {
        await rp.notifyAdmins('PayHere app changed', 'The PayHere app used to capture payments was changed (by ' + (Number(u.id) > 0 ? 'user #' + Number(u.id) : 'someone') + '). If you did not expect this, check Shop › Settings › Payments.', rp.adminUrl('page?page=rp-shop-settings&tab=payments&section=payhere'), 'rpshop-payhere-account');
      } catch (e) {
        await rp.log('PayHere app change notice failed: ' + String((e && e.message) || e).slice(0, 200), 'warning');
      }
    }
    if (after.merchant_id !== c.merchant_id || secretChanged) {
      // context().user has only {id, roles}.
      const u = (rp.context() || {}).user || {};
      const who = Number(u.id) > 0 ? 'user #' + Number(u.id) : 'someone';
      try {
        await rp.notifyAdmins('PayHere account changed', 'The PayHere merchant ' + (after.merchant_id !== c.merchant_id ? 'ID is now ' + (after.merchant_id || 'not set') : 'secret was replaced') + ' (changed by ' + who + '). If you did not expect this, check Shop › Settings › Payments.', rp.adminUrl('page?page=rp-shop-settings&tab=payments&section=payhere'), 'rpshop-payhere-account');
      } catch (e) {
        await rp.log('PayHere account change notice failed: ' + String((e && e.message) || e).slice(0, 200), 'warning');
      }
    }
    return { handled: true, errors: [] };
  }, 10, 3);
}

module.exports = { register };
