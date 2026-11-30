"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.chargeLabel = chargeLabel;
exports.buildStatement = buildStatement;
exports.invoiceForPeriod = invoiceForPeriod;
/**
 * One statement-of-account calculation for the SOA PDF, the invoice PDF and the
 * statement email, so every copy totals the same as the stored invoice.
 *
 * Keep this file identical to src/lib/statement.ts.
 *
 * Total = delivery amounts (every status except Cancelled, the same rule the
 * monthly job and the late-delivery recompute use) + the invoice's own
 * non-consumption lines (plan fee, equipment, one-time fees) + every manual
 * charge, discount and carry-over stored on the invoice.
 */
const billing_period_1 = require("./billing-period");
const EPS = 0.005;
function num(value) {
    const n = typeof value === 'string' ? Number(value.replace(/[^0-9.-]/g, '')) : Number(value !== null && value !== void 0 ? value : 0);
    return Number.isFinite(n) ? n : 0;
}
function sortTime(value) {
    if (!value)
        return 0;
    if (value instanceof Date)
        return value.getTime();
    const maybe = value;
    if (typeof maybe.toDate === 'function')
        return maybe.toDate().getTime();
    if (typeof maybe.seconds === 'number')
        return maybe.seconds * 1000;
    const t = new Date(value).getTime();
    return Number.isFinite(t) ? t : 0;
}
/** Short, customer-facing label for a stored manual charge. */
function chargeLabel(charge) {
    if (charge.kind === 'carryover') {
        return charge.billingPeriod ? `Carry-over from ${charge.billingPeriod}` : 'Carry-over from a previous statement';
    }
    const text = String(charge.description || '').trim();
    return text || (num(charge.amount) < 0 ? 'Discount' : 'Adjustment');
}
function buildStatement(input) {
    const invoice = input.invoice || null;
    const consumption = input.isConsumptionBased !== false;
    const price = typeof input.pricePerLiter === 'number' ? input.pricePerLiter : undefined;
    const rows = [...input.deliveries]
        .sort((a, b) => sortTime(a.date) - sortTime(b.date))
        .map((delivery) => {
        const counted = delivery.status !== 'Cancelled';
        return {
            delivery,
            containers: Number(delivery.volumeContainers) || 0,
            liters: (0, billing_period_1.deliveryLiters)(delivery),
            amount: counted ? (0, billing_period_1.deliveryBilledAmount)(delivery, price) : 0,
            counted,
        };
    });
    const countedRows = rows.filter((row) => row.counted);
    const waterTotal = consumption ? (0, billing_period_1.roundMoney)(countedRows.reduce((sum, row) => sum + row.amount, 0)) : 0;
    const charges = [];
    const manual = ((invoice === null || invoice === void 0 ? void 0 : invoice.manualCharges) || []).filter((charge) => Math.abs(num(charge.amount)) >= EPS);
    const manualTotal = (0, billing_period_1.roundMoney)(manual.reduce((sum, charge) => sum + num(charge.amount), 0));
    const equipment = (0, billing_period_1.roundMoney)(num(invoice === null || invoice === void 0 ? void 0 : invoice.equipmentAmount));
    const oneTime = (0, billing_period_1.roundMoney)(num(invoice === null || invoice === void 0 ? void 0 : invoice.oneTimeFees));
    if (!consumption && invoice) {
        const stored = typeof invoice.nonConsumptionAmount === 'number'
            ? invoice.nonConsumptionAmount
            : num(invoice.amount);
        const plan = (0, billing_period_1.roundMoney)(stored - equipment - oneTime - manualTotal);
        if (Math.abs(plan) >= EPS)
            charges.push({ kind: 'plan', label: 'Plan subscription', amount: plan });
    }
    if (Math.abs(equipment) >= EPS)
        charges.push({ kind: 'equipment', label: 'Equipment', amount: equipment });
    if (Math.abs(oneTime) >= EPS)
        charges.push({ kind: 'one-time', label: 'One-time fees', amount: oneTime });
    for (const charge of manual) {
        charges.push({ kind: 'adjustment', label: chargeLabel(charge), amount: (0, billing_period_1.roundMoney)(num(charge.amount)) });
    }
    const chargesTotal = (0, billing_period_1.roundMoney)(charges.reduce((sum, line) => sum + line.amount, 0));
    const computedTotal = (0, billing_period_1.roundMoney)(waterTotal + chargesTotal);
    const invoiceAmount = invoice && invoice.amount !== undefined && invoice.amount !== null ? (0, billing_period_1.roundMoney)(num(invoice.amount)) : null;
    const difference = invoiceAmount === null ? 0 : (0, billing_period_1.roundMoney)(invoiceAmount - computedTotal);
    const matchesInvoice = Math.abs(difference) < EPS;
    const lines = [];
    if (consumption)
        lines.push({ kind: 'water', label: 'Water refills', amount: waterTotal });
    lines.push(...charges);
    if (!matchesInvoice)
        lines.push({ kind: 'balance', label: 'Other invoice adjustment', amount: difference });
    return {
        rows,
        deliveryCount: countedRows.length,
        containers: countedRows.reduce((sum, row) => sum + row.containers, 0),
        liters: (0, billing_period_1.roundMoney)(countedRows.reduce((sum, row) => sum + row.liters, 0)),
        waterTotal,
        charges,
        chargesTotal,
        computedTotal,
        invoiceAmount,
        difference: matchesInvoice ? 0 : difference,
        matchesInvoice,
        lines,
        total: invoiceAmount === null ? computedTotal : invoiceAmount,
    };
}
/** The invoice whose billing period is `periodLabel` (e.g. "November 2026"), preferring an open one. */
function invoiceForPeriod(invoices, periodLabel) {
    const matches = (invoices || []).filter((invoice) => {
        if (!invoice || !invoice.id || !invoice.id.startsWith('INV-') || invoice.id.startsWith('INV-EST'))
            return false;
        if (invoice.billingPeriod)
            return invoice.billingPeriod === periodLabel;
        return String(invoice.description || '').includes(periodLabel);
    });
    if (matches.length === 0)
        return null;
    const open = matches.find((invoice) => invoice.status !== 'Paid');
    return open || matches[0];
}
//# sourceMappingURL=statement.js.map