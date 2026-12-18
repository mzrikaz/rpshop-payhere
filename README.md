# RP Shop PayHere: a RustPress plugin for PayHere payments in Sri Lanka

[![Downloads](https://img.shields.io/github/downloads/mzrikaz/rpshop-payhere/total)](https://github.com/mzrikaz/rpshop-payhere/releases)
[![Release](https://img.shields.io/github/v/release/mzrikaz/rpshop-payhere)](https://github.com/mzrikaz/rpshop-payhere/releases/latest)

RP Shop PayHere is a [RustPress](https://rustpress.witsberry.com) plugin that takes card and mobile wallet payments through PayHere at the checkout of an [RP Shop](https://github.com/mzrikaz/rp-shop) store, using your existing PayHere merchant account. It replaces the WooCommerce "PayHere Payment Gateway" plugin and reads its saved settings, so a shop moved from WordPress keeps taking payments without re-entering anything.

It runs sandboxed.

![RP Shop checkout page](screenshot.webp)

## What it does

- Adds PayHere to the checkout: Visa, Mastercard, American Express and mobile wallets.
- On-site checkout: the PayHere payment window opens over your page. If it can't load, or JavaScript is off, customers go to the PayHere payment page instead.
- Sends the order lines and delivery address to PayHere.
- Updates orders from PayHere's notifications: paid, on hold, failed or cancelled (customers can try again), held (authorized). A chargeback sends you a notice.
- Bank offers: a lower amount charged by PayHere shows as a discount line on the order.
- Hold on card: authorize at checkout and capture later from the order screen, in full or for less.
- Sandbox mode for test payments.
- Currencies: LKR, USD, GBP, EUR, AUD.

## Requirements

- RustPress 0.1.36 or later.
- RP Shop 0.8.0 or later (installed and active).
- A PayHere merchant account.

## Installation

1. Install and activate RP Shop first.
2. In your RustPress admin, open **Plugins › Add New**.
3. Find **RP Shop PayHere**, click Install, then Activate.

## Settings

Go to **Shop › Settings › Payments › PayHere**.

1. Enter your **Merchant ID** and **Merchant secret** (in PayHere: Settings › Domains & Credentials, for this site's domain). A site moved from WordPress already has them from the old plugin.
2. In your PayHere account (Settings › Domains & Credentials), add this site's domain. The notify address shown under Merchant secret is sent with each payment; nothing to set for it.
3. To test first, turn on **Sandbox mode** and use a PayHere sandbox account. Turn it off to take real payments (off by default on a new install).
4. Turn on **Enable PayHere**.
5. **On-site checkout** (on by default) opens the PayHere window over your page. Turn it off to send customers to the PayHere page.
6. Optional: choose an image (for example a card logos banner), the title and description customers see.

### Hold on card (optional)

Set **Payment action** to Authorize. Orders then wait in Payment authorized. To capture from the order screen, create an app in PayHere › Settings › API Keys with the Payment Capture permission and enter its **App ID** and **App secret**. Your PayHere account must have authorization turned on.

Only administrators can change the PayHere settings. Staff who can edit shop orders can capture held payments.

## Privacy and outside services

- The payment form sends PayHere the order number, amount and currency, the products (name, ID, price, quantity), the customer's name, email, phone, billing and delivery address, and the order key (to match PayHere's reply). PayHere processes the payment.
- With on-site checkout on, PayHere's script (payhere.lk) loads on the payment step only.
- The plugin calls PayHere's servers itself only when staff capture a held payment.
- The merchant secret and app secret are never shown again after saving, never sent to the browser and never logged.

## What it stores

- Options named rpshop_payhere_* (its settings, including the secrets). When you delete the plugin, RustPress offers to remove them; leftovers can be removed in **Tools › Database**.
- It reads the old WooCommerce option woocommerce_payhere_settings and never changes it.
- Payment details go on the order through RP Shop (PayHere payment ID, messages, the authorization token for held payments, capture date and amount).
- No tables of its own.

## Permissions

- Site options (`options`): its own settings and the old PayHere settings.
- Read content (`content:read`): the address of the checkout image.
- Call other websites (`network`), only www.payhere.lk and sandbox.payhere.lk: capturing held payments.

## FAQ

**Do I need the WooCommerce PayHere plugin?**
No. This plugin takes its place and reads its settings.

**Why do payments fail with a domain error?**
PayHere only accepts payments from domains approved in your PayHere account. Add this site's domain there.

**Can I capture only part of a held payment?**
Yes, up to the authorized amount, once. The rest goes back to the customer.

**Can I test without real money?**
Yes. Turn on Sandbox mode and use a PayHere sandbox account.

## Licence and credits

MIT. See LICENSE. Made by [Witsberry Ltd](https://witsberry.com).

The icon is the PayHere logo, a trademark of its owner, shown only to name the service this plugin connects to; it is not covered by the MIT licence. This plugin is not made or endorsed by PayHere.
