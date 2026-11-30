const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { buildStatement, invoiceForPeriod, chargeLabel } = require('../lib/statement');
const email = require('../lib/email');

const PRICE = 3.3333333333333335;
const d = (id, date, containers, amount, status = 'Delivered') => ({ id, date, volumeContainers: containers, liters: containers * 19.5, amount, status });

// Live November 2026 data as of Dec 1, 2026 (after the late deliveries were entered).
const foxNovember = [
    d('D-903108', '2026-11-03T16:00:00.000Z', 4, 260),
    d('D-679983', '2026-11-06T16:00:00.000Z', 4, 260),
    d('D-702914', '2026-11-10T16:00:00.000Z', 3, 195),
    d('D-189270', '2026-11-15T16:00:00.000Z', 4, 260),
    d('D-212274', '2026-11-20T16:00:00.000Z', 3, 195),
    d('D-230991', '2026-11-27T16:00:00.000Z', 3, 195),
];
const foxInvoice = {
    id: 'INV-JlVJa-November-2026',
    amount: 1690,
    billingPeriod: 'November 2026',
    consumptionAmount: 1365,
    nonConsumptionAmount: 325,
    equipmentAmount: 0,
    oneTimeFees: 0,
    status: 'Upcoming',
    manualCharges: [
        { id: 'manual-1769497503644', amount: 0, description: 'Dispenser Security Fee (One-time)' },
        { id: 'wJ3a5MRDdsSNtfyRM5LH', amount: -60, description: 'Inconvenience discount' },
        { id: 'ZXlWKOEUOHL8MgGfT3D6', amount: -60, description: 'Inconvenience discount' },
        { id: 'SW9RtyVQgJnzMaIJTTBa', amount: -60, description: 'Convenience discount' },
        { id: 'pxQXto7JFiXQ3CzaSBUT', amount: 180, description: 'P5 / Gallons Increased' },
        { id: 'carryover-INV-JlVJa-June-2026', amount: 325, kind: 'carryover', billingPeriod: 'June 2026', invoiceId: 'INV-JlVJa-June-2026', description: 'Carry-over from paid June 2026 invoice INV-JlVJa-June-2026: stored delivery amounts plus invoice charges total ₱1170.00 and the period\'s invoices total ₱845.00.' },
    ],
};

test('client and functions statement calculations stay identical', () => {
    const functionsCopy = fs.readFileSync(path.join(__dirname, '../src/statement.ts'), 'utf8');
    const clientCopy = fs.readFileSync(path.join(__dirname, '../../src/lib/statement.ts'), 'utf8');
    assert.equal(clientCopy, functionsCopy);
});

test('Fox November statement totals the invoice: deliveries plus adjustments and carry-over', () => {
    const s = buildStatement({ deliveries: foxNovember, invoice: foxInvoice, pricePerLiter: PRICE });
    assert.equal(s.waterTotal, 1365);
    assert.equal(s.deliveryCount, 6);
    assert.equal(s.containers, 21);
    assert.equal(s.liters, 409.5);
    assert.equal(s.chargesTotal, 325);
    assert.equal(s.computedTotal, 1690);
    assert.equal(s.total, 1690);
    assert.equal(s.matchesInvoice, true);
    assert.deepEqual(s.lines.map((l) => [l.label, l.amount]), [
        ['Water refills', 1365],
        ['Inconvenience discount', -60],
        ['Inconvenience discount', -60],
        ['Convenience discount', -60],
        ['P5 / Gallons Increased', 180],
        ['Carry-over from June 2026', 325],
    ]);
    assert.equal(s.lines.reduce((sum, l) => sum + l.amount, 0), 1690);
});

test('Extreme Gains and NEW BIG 4 J November match their invoices', () => {
    const eg = buildStatement({
        deliveries: [
            d('D-769111', '2026-11-02T16:00:00.000Z', 10, 650),
            d('D-638550', '2026-11-08T16:00:00.000Z', 10, 650),
            d('D-373397', '2026-11-14T16:00:00.000Z', 12, 780),
            d('D-657834', '2026-11-20T16:00:00.000Z', 12, 780),
            d('D-095405', '2026-11-25T16:00:00.000Z', 12, 780),
        ],
        invoice: { id: 'INV-5Varb-November-2026', amount: 3640, consumptionAmount: 3640, nonConsumptionAmount: 0 },
    });
    assert.equal(eg.total, 3640);
    assert.equal(eg.matchesInvoice, true);
    assert.equal(eg.containers, 56);

    const nb4 = buildStatement({
        deliveries: [
            d('D-784331', '2026-11-04T16:00:00.000Z', 10, 650),
            d('D-606962', '2026-11-10T16:00:00.000Z', 10, 650),
            d('D-625538', '2026-11-24T16:00:00.000Z', 10, 650),
        ],
        invoice: { id: 'INV-eJRfs-November-2026', amount: 1950, manualCharges: [{ description: 'Sanitation Visit', amount: 0 }] },
    });
    assert.equal(nb4.total, 1950);
    assert.equal(nb4.matchesInvoice, true);
    assert.deepEqual(nb4.lines.map((l) => l.label), ['Water refills']);
});

test('cancelled deliveries are listed but not billed; pending ones count like the monthly job', () => {
    const s = buildStatement({
        deliveries: [d('A', '2026-11-01T16:00:00.000Z', 2, 130, 'Cancelled'), d('B', '2026-11-02T16:00:00.000Z', 2, 130, 'Pending'), { id: 'C', date: '2026-11-03T16:00:00.000Z', volumeContainers: 3, status: 'In Transit' }],
        pricePerLiter: PRICE,
    });
    assert.equal(s.rows.length, 3);
    assert.equal(s.deliveryCount, 2);
    assert.equal(s.waterTotal, 325);
    assert.equal(s.total, 325);
    assert.equal(s.invoiceAmount, null);
});

test('a stale invoice shows the gap instead of hiding it', () => {
    const s = buildStatement({ deliveries: foxNovember, invoice: { ...foxInvoice, amount: 1040 } });
    assert.equal(s.matchesInvoice, false);
    assert.equal(s.difference, -650);
    assert.equal(s.total, 1040);
    assert.equal(s.lines.at(-1).kind, 'balance');
    assert.equal(s.lines.reduce((sum, l) => sum + l.amount, 0), 1040);
});

test('fixed plans bill the plan fee plus equipment and charges, not the deliveries', () => {
    const s = buildStatement({
        deliveries: [d('A', '2026-11-01T16:00:00.000Z', 10, 650)],
        isConsumptionBased: false,
        invoice: { id: 'INV-x-November-2026', amount: 3700, nonConsumptionAmount: 3700, equipmentAmount: 200, oneTimeFees: 0, manualCharges: [{ description: 'Discount', amount: -100 }] },
    });
    assert.deepEqual(s.lines.map((l) => [l.label, l.amount]), [['Plan subscription', 3600], ['Equipment', 200], ['Discount', -100]]);
    assert.equal(s.matchesInvoice, true);
});

test('invoiceForPeriod picks the period invoice by billingPeriod or description', () => {
    const invoices = [
        { id: 'INV-a-October-2026', billingPeriod: 'October 2026', status: 'Paid' },
        { id: 'INV-a-June-2026', description: 'Bill for June 2026', status: 'Paid' },
        { id: 'INV-EST-1', billingPeriod: 'November 2026' },
        foxInvoice,
    ];
    assert.equal(invoiceForPeriod(invoices, 'November 2026').id, 'INV-JlVJa-November-2026');
    assert.equal(invoiceForPeriod(invoices, 'June 2026').id, 'INV-a-June-2026');
    assert.equal(invoiceForPeriod(invoices, 'May 2026'), null);
    assert.equal(chargeLabel({ kind: 'carryover', amount: 5 }), 'Carry-over from a previous statement');
});

test('updated statement email says it replaces the earlier one and shows the breakdown', () => {
    const s = buildStatement({ deliveries: foxNovember, invoice: foxInvoice });
    const t = email.getUpdatedStatementTemplate('Fox Chemicals and Development', foxInvoice.id, s.total, 'November 2026', { deliveries: 6, containers: 21, liters: 409.5 }, s.lines);
    assert.equal(t.subject, 'Updated statement of account — November 2026');
    assert.ok(t.html.includes('₱1,690.00'));
    assert.ok(t.html.includes('₱1,365.00'));
    assert.ok(t.html.includes('Carry-over from June 2026'));
    assert.ok(t.html.includes('replaces the November 2026 statement'));
    assert.ok(t.html.includes('https://riverbusiness.web.app/dashboard/billing'));
});
