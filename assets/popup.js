// On-site checkout: opens PayHere's payment window over RP Shop's order-pay page (PayHere's own script,
// payhere-2.0.js from payhere.lk). Any problem (script blocked, slow, error) falls back to the normal form
// submit, which goes to the PayHere page. Values come from the form's hidden fields, signed on the server.
(function () {
  'use strict';
  var form = document.querySelector('form[data-rpsph-popup]');
  if (!form) return;
  var status = form.querySelector('.rpsph-status');
  var button = form.querySelector('button[type="submit"]');
  // Back from PayHere's cancel link: wait for the customer to press Pay instead of opening the window again.
  var cancelled = /[?&]cancelled=1(?:&|$)/.test(window.location.search);
  var ready = false;
  var left = false;

  function say(text) {
    if (status) status.textContent = text;
  }
  function payment() {
    var data = {};
    var inputs = form.querySelectorAll('input[type="hidden"]');
    for (var i = 0; i < inputs.length; i++) data[inputs[i].name] = inputs[i].value;
    data.sandbox = form.getAttribute('data-rpsph-sandbox') === '1';
    // Hold on card: PayHere's popup authorizes instead of charging.
    if (form.getAttribute('data-rpsph-authorize') === '1') data.authorize = true;
    return data;
  }
  function fallback() {
    if (left) return;
    left = true;
    say('Taking you to PayHere...');
    if (button) button.disabled = true;
    form.submit();
  }
  var stuck = null;
  var given = false;
  function start() {
    if (left) return;
    if (!ready || !window.payhere) {
      fallback();
      return;
    }
    say('');
    if (button) button.disabled = true;
    // No callback at all (window blocked): give the button back so the customer isn't stuck.
    clearTimeout(stuck);
    stuck = setTimeout(function () {
      if (left) return;
      // The window may still be open somewhere: the next press goes to the PayHere page, not a second window.
      given = true;
      say('If the payment window did not open, press Pay now with PayHere to continue on the PayHere page.');
      if (button) button.disabled = false;
    }, 20000);
    try {
      window.payhere.startPayment(payment());
    } catch (err) {
      fallback();
    }
  }
  if (cancelled) say('Payment cancelled. Your order is saved: press Pay now with PayHere to try again.');

  var timer = setTimeout(function () {
    if (!ready && !cancelled) fallback();
  }, 10000);
  var script = document.createElement('script');
  script.src = 'https://www.payhere.lk/lib/payhere-2.0.js';
  script.async = true;
  script.onload = function () {
    clearTimeout(timer);
    if (left) return; // already gone to the PayHere page
    if (!window.payhere || typeof window.payhere.startPayment !== 'function') {
      if (!cancelled) fallback();
      return;
    }
    ready = true;
    window.payhere.onCompleted = function () {
      clearTimeout(stuck);
      say('Payment sent. Loading your order...');
      var back = form.querySelector('input[name="return_url"]');
      window.location.assign(back ? back.value : window.location.href);
    };
    window.payhere.onDismissed = function () {
      clearTimeout(stuck);
      given = false;
      say('The payment window was closed. Your order is saved: press Pay now with PayHere to try again.');
      if (button) {
        button.disabled = false;
        button.focus();
      }
    };
    window.payhere.onError = function () {
      clearTimeout(stuck);
      say('The payment window could not open.');
      setTimeout(fallback, 1200);
    };
    if (!cancelled) start();
  };
  script.onerror = function () {
    clearTimeout(timer);
    if (!cancelled) fallback();
  };
  document.head.appendChild(script);

  // Back from the PayHere page with the browser's Back button (page restored from memory): usable again.
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted) return;
    clearTimeout(stuck);
    left = false;
    given = false;
    say('');
    if (button) button.disabled = false;
  });

  form.addEventListener('submit', function (ev) {
    if (left) return;
    if (given) {
      ev.preventDefault();
      fallback();
    } else if (ready) {
      ev.preventDefault();
      start();
    }
  });
})();
