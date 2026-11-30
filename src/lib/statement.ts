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
import { deliveryBilledAmount, deliveryLiters, roundMoney } from './billing-period';

export interface StatementDeliveryInput {
    id?: string;
    date?: unknown;
    volumeContainers?: number;
    liters?: number;
    amount?: number;
    status?: string;
}

export interface StatementChargeInput {
    id?: string;
    description?: string;
    amount?: number | string;
    kind?: string;
    billingPeriod?: string;
}

export interface StatementInvoiceInput {
    id?: string;
    amount?: number | string;
    description?: string;
    billingPeriod?: string;
    consumptionAmount?: number;
    nonConsumptionAmount?: number;
    equipmentAmount?: number;
    oneTimeFees?: number;
    manualCharges?: StatementChargeInput[];
}

export type StatementLineKind = 'water' | 'plan' | 'equipment' | 'one-time' | 'adjustment' | 'balance';

export interface StatementLine {
    kind: StatementLineKind;
    label: string;
    amount: number;
}

export interface StatementDeliveryRow<T extends StatementDeliveryInput = StatementDeliveryInput> {
    delivery: T;
    containers: number;
    liters: number;
    amount: number;
    counted: boolean;
}

export interface Statement<T extends StatementDeliveryInput = StatementDeliveryInput> {
    rows: StatementDeliveryRow<T>[];
    deliveryCount: number;
    containers: number;
    liters: number;
    waterTotal: number;
    /** Everything after water: plan fee, equipment, one-time fees, manual charges, carry-overs. */
    charges: StatementLine[];
    chargesTotal: number;
    /** Water plus charges, from the deliveries and the invoice's stored lines. */
    computedTotal: number;
    /** The stored invoice amount, when an invoice was given. */
    invoiceAmount: number | null;
    /** invoiceAmount - computedTotal (0 when they agree or there is no invoice). */
    difference: number;
    matchesInvoice: boolean;
    /** Lines for an invoice/summary table, water first. Total of these equals `total`. */
    lines: StatementLine[];
    /** The amount to show as due: the invoice amount when there is one, else computedTotal. */
    total: number;
}

const EPS = 0.005;

function num(value: unknown): number {
    const n = typeof value === 'string' ? Number(value.replace(/[^0-9.-]/g, '')) : Number(value ?? 0);
    return Number.isFinite(n) ? n : 0;
}

function sortTime(value: unknown): number {
    if (!value) return 0;
    if (value instanceof Date) return value.getTime();
    const maybe = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybe.toDate === 'function') return maybe.toDate().getTime();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
    const t = new Date(value as string).getTime();
    return Number.isFinite(t) ? t : 0;
}

/** Short, customer-facing label for a stored manual charge. */
export function chargeLabel(charge: StatementChargeInput): string {
    if (charge.kind === 'carryover') {
        return charge.billingPeriod ? `Carry-over from ${charge.billingPeriod}` : 'Carry-over from a previous statement';
    }
    const text = String(charge.description || '').trim();
    return text || (num(charge.amount) < 0 ? 'Discount' : 'Adjustment');
}

export function buildStatement<T extends StatementDeliveryInput>(input: {
    deliveries: T[];
    invoice?: StatementInvoiceInput | null;
    /** Only used for a delivery with no stored amount (the monthly job does the same). */
    pricePerLiter?: number;
    /** Fixed plans bill the plan price, not the deliveries. Defaults to consumption. */
    isConsumptionBased?: boolean;
}): Statement<T> {
    const invoice = input.invoice || null;
    const consumption = input.isConsumptionBased !== false;
    const price = typeof input.pricePerLiter === 'number' ? input.pricePerLiter : undefined;

    const rows: StatementDeliveryRow<T>[] = [...input.deliveries]
        .sort((a, b) => sortTime(a.date) - sortTime(b.date))
        .map((delivery) => {
            const counted = delivery.status !== 'Cancelled';
            return {
                delivery,
                containers: Number(delivery.volumeContainers) || 0,
                liters: deliveryLiters(delivery),
                amount: counted ? deliveryBilledAmount(delivery, price) : 0,
                counted,
            };
        });
    const countedRows = rows.filter((row) => row.counted);
    const waterTotal = consumption ? roundMoney(countedRows.reduce((sum, row) => sum + row.amount, 0)) : 0;

    const charges: StatementLine[] = [];
    const manual = (invoice?.manualCharges || []).filter((charge) => Math.abs(num(charge.amount)) >= EPS);
    const manualTotal = roundMoney(manual.reduce((sum, charge) => sum + num(charge.amount), 0));
    const equipment = roundMoney(num(invoice?.equipmentAmount));
    const oneTime = roundMoney(num(invoice?.oneTimeFees));

    if (!consumption && invoice) {
        const stored = typeof invoice.nonConsumptionAmount === 'number'
            ? invoice.nonConsumptionAmount
            : num(invoice.amount);
        const plan = roundMoney(stored - equipment - oneTime - manualTotal);
        if (Math.abs(plan) >= EPS) charges.push({ kind: 'plan', label: 'Plan subscription', amount: plan });
    }
    if (Math.abs(equipment) >= EPS) charges.push({ kind: 'equipment', label: 'Equipment', amount: equipment });
    if (Math.abs(oneTime) >= EPS) charges.push({ kind: 'one-time', label: 'One-time fees', amount: oneTime });
    for (const charge of manual) {
        charges.push({ kind: 'adjustment', label: chargeLabel(charge), amount: roundMoney(num(charge.amount)) });
    }

    const chargesTotal = roundMoney(charges.reduce((sum, line) => sum + line.amount, 0));
    const computedTotal = roundMoney(waterTotal + chargesTotal);
    const invoiceAmount = invoice && invoice.amount !== undefined && invoice.amount !== null ? roundMoney(num(invoice.amount)) : null;
    const difference = invoiceAmount === null ? 0 : roundMoney(invoiceAmount - computedTotal);
    const matchesInvoice = Math.abs(difference) < EPS;

    const lines: StatementLine[] = [];
    if (consumption) lines.push({ kind: 'water', label: 'Water refills', amount: waterTotal });
    lines.push(...charges);
    if (!matchesInvoice) lines.push({ kind: 'balance', label: 'Other invoice adjustment', amount: difference });

    return {
        rows,
        deliveryCount: countedRows.length,
        containers: countedRows.reduce((sum, row) => sum + row.containers, 0),
        liters: roundMoney(countedRows.reduce((sum, row) => sum + row.liters, 0)),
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
export function invoiceForPeriod<T extends { id?: string; billingPeriod?: string; description?: string; status?: string }>(
    invoices: T[] | null | undefined,
    periodLabel: string,
): T | null {
    const matches = (invoices || []).filter((invoice) => {
        if (!invoice || !invoice.id || !invoice.id.startsWith('INV-') || invoice.id.startsWith('INV-EST')) return false;
        if (invoice.billingPeriod) return invoice.billingPeriod === periodLabel;
        return String(invoice.description || '').includes(periodLabel);
    });
    if (matches.length === 0) return null;
    const open = matches.find((invoice) => invoice.status !== 'Paid');
    return open || matches[0];
}
