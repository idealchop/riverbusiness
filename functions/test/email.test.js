const test = require('node:test');
const assert = require('node:assert');
const email = require('../lib/email.js');
const links = require('../lib/app-links.js');

test('app links default to riverbusiness.web.app', () => {
  delete process.env.RB_APP_URL;
  assert.strictEqual(links.appUrl(links.APP_PATHS.billing), 'https://riverbusiness.web.app/dashboard/billing');
});

test('peso amounts are formatted in full with commas', () => {
  assert.strictEqual(email.formatPeso(12345.5), '₱12,345.50');
  assert.strictEqual(email.formatPeso('1235'), '₱1,235.00');
});

test('templates link to the new app and never the old domains', () => {
  const all = [
    email.getNewInvoiceTemplate('A & B', 'INV-1', 2600, 'September 2026', { deliveries: 2, containers: 4 }),
    email.getPaymentReminderTemplate('A', 1235, 'October 2026'),
    email.getPaymentStatusTemplate('A', 'INV-1', 845, 'Paid'),
    email.getDeliveryStatusTemplate('A', 'Delivered', 'D1', 3, { date: '2026-11-28' }),
    email.getRefillRequestTemplate('A', 'Out for Delivery', 'R1'),
    email.getTopUpConfirmationTemplate('A', 500),
    email.getWelcomeUnclaimedTemplate('A', 'C1', 'Plan', 'Addr', 'Mon / Weekly'),
    email.getLeaveStatusTemplate('E', 'Vacation', 'x', 'approved'),
  ];
  for (const t of all) {
    assert.ok(t.html.includes('https://riverbusiness.web.app/'), t.subject);
    assert.ok(!/app\.riverph\.com|hosted\.app/.test(t.html), t.subject);
  }
  assert.ok(all[0].html.includes('/dashboard/billing'));
  assert.ok(all[0].html.includes('A &amp; B'));
  assert.ok(all[0].html.includes('₱2,600.00'));
});
