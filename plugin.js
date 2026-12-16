const rp = require('rustpress')();

// Settings live in RP Shop's Shop › Settings › Payments (lib/settings-screen.js), not a screen of their own.
require('./lib/gateway.js').register(rp);

rp.run();
