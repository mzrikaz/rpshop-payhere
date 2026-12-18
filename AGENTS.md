# RP Shop PayHere (slug rpshop-payhere): PayHere Checkout API gateway for RP Shop (sandboxed JS)
Native rewrite of WooCommerce's "PayHere Payment Gateway" 2.4.6 features (GPL source studied, no code copied). Owner-approved port plan: phase 1 (this), phase 2 hold on card (authorize + capture, App ID/Secret, network permission), phase 3 saved cards (tokenizer + charging API, customer accounts in rp-shop, My account at /my-account/, admin Cards on file). Out of scope: subscriptions, WooCommerce block checkout.

## Files
- `plugin.js`: wiring only.
- `lib/settings-screen.js`: PayHere's fields in RP Shop's Shop › Settings › Payments (filters rpshop_gateway_settings, rpshop_gateway_settings_save; save only when fired_by rp-shop and the user can manage_options (owner: administrators only); all fields checked before any write; a changed merchant ID needs its secret; empty ID = old WooCommerce details; turning on needs an ID + secret as config.load(rp, pending) would use them; an image saved as an address is kept when the field is empty (image_clear checkbox removes it); clearing the ID clears the own secret; a changed merchant ID or secret sends an admin notice (group rpshop-payhere-account, never the secret); never saved and no old plugin option: enabled defaults off; secret never sent, only set/not set). Gateway lists currencies (LKR, USD, GBP, EUR, AUD) for rp-shop's currency check.
- `lib/merchant.js` (was config.js until 0.3.1: the installer treats config.js as a private settings file and never replaced it, so 0.2.0/0.3.0 ran the 0.1.x copy; never name a file config.js again; the stale installed lib/config.js is unused): own(), saveOwn(); load() = own options rpshop_payhere_* (enabled, title, description, sandbox, onsite, image, merchant_id, merchant_secret) or, when merchant fields are empty, the old WooCommerce option woocommerce_payhere_settings (merchant_id or mechant_id, secret, test_mode, title, description, enabled, onsite_checkout, banner_image). Secret never returned or logged.
- `lib/gateway.js`: filters rpshop_payment_gateways (adds {id: 'payhere', plugin: 'rpshop-payhere', icon}) and rpshop_payment_form (form posting to PayHere, hash signed server-side, line items item_name_N/item_number_N/amount_N/quantity_N, delivery_*); POST /rpshop-payhere/notify; enqueues assets/popup.js on /checkout/order-pay/<id>/ when on-site checkout is on; AI tool rpshop_payhere_status (read, no secrets).
- `assets/popup.js`: on-site checkout. Loads https://www.payhere.lk/lib/payhere-2.0.js, payhere.startPayment(hidden fields + sandbox flag). Falls back to the plain form submit (redirect) on load error, 10 s timeout, onError, or no JavaScript. ?cancelled=1: waits for the button.
- `lib/capture.js`: filter rpshop_gateway_capture (rp-shop's order screen): checks id 'payhere', fired_by rp-shop, edit_shop_orders; amount <= auth amount (rp-shop holds the lock and the captured check); POST /merchant/v1/oauth/token (Basic base64(app_id:app_secret), hand-written base64: no btoa in the sandbox) then POST /merchant/v1/payment/capture (Bearer, JSON {deduction_details 'Capture Payment for Order : #id', amount, authorization_token}); success = status '1' and data.status_code '2'; fires rpshop_payment_complete {amount: order total, captured_amount + discount_label 'Not captured' + partial_capture '1' when less}; returns {handled, ok, message, captured_amount}; no answer, HTTP 5xx or unreadable body -> {ok:false, unknown:true} (rp-shop blocks retries for a day); a throwing doAction after a real capture still returns ok. rp-shop writes payhere_capture_date / payhere_capture_amount (this plugin has no content:write). Never logs tokens or secrets; no answer = staff told to check PayHere before retrying.
- `lib/md5.js`: bundled MD5 (PayHere protocol only); rp.hash('md5') tried first; known-answer self test gates payments.

## Addresses
- POST /rpshop-payhere/notify: PayHere server callback. Status 2 -> rpshop_payment_complete (message, captured_amount, discount_label "PayHere Payment Gateway Discount"); 0 -> rpshop_payment_pending (On hold); -1 cancelled / -2 failed -> rpshop_payment_failed (rp-shop leaves the order Failed so Try again works); -3 chargeback -> admin notice; 3 authorized -> rpshop_payment_authorized (authorization_token); others logged.
- Checkout endpoint: https://www.payhere.lk/pay/checkout, or /pay/authorize when payment_action = authorization (sandbox host sandbox.payhere.lk). Popup: payment.authorize = true (data-rpsph-authorize). Server-side HTTP only for capture (network: www.payhere.lk, sandbox.payhere.lk).

## Protocol
- hash = UPPER(md5(merchant_id + order_id + amount(2dp) + currency + UPPER(md5(secret)))).
- md5sig = UPPER(md5(merchant_id + order_id + payhere_amount + payhere_currency + status_code + UPPER(md5(secret)))).
- order_id = WooCommerce order id (as the old plugin); custom_1 = order key (RP Shop checks it, plus amount and currency).
- captured_amount is not signed: rp-shop only lets it lower the total (0 < captured < amount), once per order.
- Currencies: LKR, USD, GBP, EUR, AUD.

## Permissions
- options: read woocommerce_payhere_settings (old merchant details) and own settings (takes_over payhere-payment-gateway declared since 0.4.1).
- content:read: the gateway image's address (GET /wp/v2/media/<id>, cached 1 hour in group rpshop-payhere).
- network (www.payhere.lk, sandbox.payhere.lk): capture API only, staff-triggered. Part of the owner-approved port plan (phase 2).

## Decisions
- Slug rpshop-payhere, not rp-shop-payhere: the core refuses a plugin whose slug starts with another active plugin's slug. Family: rpshop-funnels, rpshop-cart-recovery. SLUG in gateway.js must equal the folder name (rp-shop checks context.fired_by).
- Requires rp-shop (>=0.8.0: rpshop_payment_authorized, capture contract; 0.7.0: settings contract (0.6.0: rpshop_payment_pending, gateway icon, captured_amount, payload lines/delivery).
- Always listed in rpshop_payment_gateways (so it can be set up in Shop › Settings); enabled only when on AND merchant ID + secret are known.
- merchant.js also has payment_action (sale|authorization; old WC payment_action), app_id, app_secret (old WC app_id/app_secret used only as a pair). App secret: password field, set/not set only; app change sends an admin notice.
- config.load reads 11 fixed options in a loop, only on checkout/pay/notify; not cached because one is the secret (keep it out of the shared object cache).
- Merchant secret: a password field in rp-shop's screen, never printed; empty keeps the saved one. The old Settings › PayHere screen is gone (0.3.0); its saved options are the same.
- PayHere's script (payhere.lk) loads only on the order-pay page with on-site checkout on: owner consented (2026-12-05).
- On-site checkout default on when never saved (owner's choice), unless the old plugin's onsite_checkout was 'no'.
- No scope: its filters run only when RP Shop applies them; the enqueue action returns at once off the order-pay path.
- Merchant domain: PayHere only accepts payments from approved domains; the owner adds this site's domain in the PayHere account.

## Changelog
(Owner-facing history: CHANGELOG.md; keep both current.)
- 0.4.5 (docs): README.md public/SEO (title "a RustPress plugin", badges mzrikaz/rpshop-payhere, Requirements RustPress 0.1.36 + RP Shop 0.8.0, Installation, Settings, FAQ), plugin.json description, CHANGELOG.md added. No code change.
- 0.4.4: icon.png replaced with the owner's 256x256 PayHere logo (sharp at the directory's 256 px). No code change.
- 0.4.3 (owner 2026-12-18): directory icon is now icon.png, the PayHere logo the owner supplied (128x128; the directory crops/resizes to 256 WebP); icon.svg (Lucide) removed with its ISC notice. LICENSE and README say the logo is PayHere's trademark, outside the MIT licence. No code change.
- 0.4.2 (directory listing): README.md (owner-facing: features, setup, privacy, stored data, permissions, FAQ), LICENSE (MIT + Lucide ISC notice), icon.svg (Lucide credit-card on #1f3a34, family style as rp-shop), screenshot.webp (checkout with PayHere selected). No code change. check_project still reports the stale installed lib/config.js (hidden from agents, unused since 0.3.1): the owner checks the Publish file list for it.
- 0.4.1: plugin.json "takes_over": ["payhere-payment-gateway"] (the WooCommerce PayHere plugin's slug) declares the drop-in. `options` kept for now: the docs don't say whether woocommerce_payhere_settings counts as that plugin's (it could count as WooCommerce's), and losing it would flip unsaved sandbox/onsite/enabled defaults. Drop `options` only after a test install shows rpshop_payhere_status unchanged and no refused-option log lines.
- 0.4.0: hold on card (payment_action authorization, /pay/authorize, popup authorize, notify status 3), capture from rp-shop's order screen (app_id/app_secret, network permission).
- 0.3.1: load() memoized per request (one slot, cleared by saveOwn); old banner_image kept as its /wp-content/ path only (served by this site; other hosts ignored); old merchant ID checked [A-Za-z0-9]{1,20}. Settings code moved to lib/merchant.js (config.js was never updated on install: Manage showed "no settings"). Reads the old plugin's banner_image (gateway image address) and misspelled mechant_id. Image values: media ID, 'none', or unset = old banner_image.
- 0.3.0: settings moved into Shop › Settings › Payments › PayHere (rp-shop 0.7.0 contract); own Settings › PayHere screen removed (same options, nothing to re-enter); secret field masked; gateway always listed so it can be set up.
- 0.2.0: on-site checkout popup with redirect fallback (setting), gateway image setting, line items and delivery address sent, pending -> On hold, failed/cancelled -> Failed with PayHere's message, bank-offer captured_amount -> discount line. Needs rp-shop 0.6.0.
- 0.1.3: sends PayHere's status_message as `message` with rpshop_payment_complete; rp-shop (>=0.5.2) keeps it as payhere_gateway_message and writes the "PayHere payment successful. PayHere Payment ID" note, as the old WooCommerce plugin did. Older rp-shop ignores the field.
- 0.1.2: reads the old option woocommerce_payhere_settings as PHP-serialized text (bounded parser in config.js) or an object; secret key merchant_secret or secret. Before, it saw nothing (details_from none).
- 0.1.1: hooks rpshop_payment_* (rp-shop 0.2.1).
- 0.1.0: checkout payments and notify webhook (moved from the rp-shop-payhere project; same code, new slug, option prefix, notify path, tool name).
