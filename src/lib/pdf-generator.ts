
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format, subMonths, addDays, startOfMonth, addMonths, endOfDay, isWithinInterval } from 'date-fns';
import type { AppUser, Delivery, SanitationVisit, ComplianceReport, Transaction, Payment } from '@/lib/types';
import { Timestamp } from 'firebase/firestore';
import { billingRangeFromPeriodLabel, deliveriesInRange, periodLabelFromText } from '@/lib/billing-period';
import { buildStatement, type StatementInvoiceInput } from '@/lib/statement';

const LITER_RATIO = 19.5;
const containerToLiter = (containers: number) => (containers || 0) * LITER_RATIO;
/** jsPDF's built-in fonts have no peso sign, so PDFs use "P" with full amounts and commas. */
const money = (n: number) => `${Number(n) < 0 ? '-' : ''}P ${Math.abs(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** The billing period an invoice covers, e.g. "November 2026". */
export function invoicePeriodLabel(invoice: { billingPeriod?: string; description?: string }): string | null {
    return invoice.billingPeriod || periodLabelFromText(invoice.description || '') || null;
}

/** The deliveries an invoice bills: its Manila billing month (or the combined Dec 2025 - Jan 2026 window). */
export function deliveriesForInvoice<T extends { date: unknown }>(invoice: { billingPeriod?: string; description?: string }, deliveries: T[] | null | undefined): T[] {
    const label = invoicePeriodLabel(invoice);
    const range = label ? billingRangeFromPeriodLabel(label) : null;
    if (!range) return [];
    return deliveriesInRange(deliveries || [], range.start, range.end);
}

const toSafeDate = (val: any): Date => {
    if (!val) return new Date();
    if (val instanceof Timestamp) return val.toDate();
    if (val instanceof Date) return val;
    if (typeof val === 'object' && 'seconds' in val) return new Date(val.seconds * 1000);
    const d = new Date(val);
    return isNaN(d.getTime()) ? new Date() : d;
};

const getSanitationPassRate = (v: SanitationVisit) => {
    if (!v.dispenserReports || v.dispenserReports.length === 0) return 'N/A';
    let total = 0;
    let passed = 0;
    v.dispenserReports.forEach(r => {
        if (r.checklist) {
            total += r.checklist.length;
            passed += r.checklist.filter(item => item.checked).length;
        }
    });
    return total > 0 ? `${((passed / total) * 100).toFixed(0)}%` : 'N/A';
};

interface MonthlySOAProps {
    user: AppUser;
    deliveries: Delivery[];
    sanitationVisits: SanitationVisit[];
    complianceReports: ComplianceReport[];
    totalAmount?: number;
    billingPeriod: string;
    branches?: AppUser[] | null;
    transactions?: Transaction[] | null;
    /** The invoice for this billing period. When given, the PDF adds its charges and totals the invoice amount. */
    invoice?: Payment | null;
}

export const generateMonthlySOA = async ({ user, deliveries, sanitationVisits, complianceReports, billingPeriod, branches, transactions, invoice }: MonthlySOAProps) => {
    const doc = new jsPDF('p', 'pt');
    const pageWidth = doc.internal.pageSize.width;
    const margin = 40;
    const isParent = user.accountType === 'Parent';
    const pricePerLiter = user.plan?.price || 0;
    const pricePerContainer = pricePerLiter * LITER_RATIO;

    // 1. High-Fidelity Header (Solid Blue Banner)
    doc.setFillColor(83, 142, 194); // #538ec2
    doc.rect(0, 0, pageWidth, 120, 'F');

    // Left Side Header Text
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(22);
    doc.setFont('helvetica', 'bold');
    doc.text('River Philippines', margin, 55);

    doc.setFontSize(14);
    doc.text('Statement of Account', margin, 78);

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Plan: ${user.plan?.name || 'N/A'}`, margin, 95);

    // Right Side Banner Metadata
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text('STATEMENT DATE:', pageWidth - margin, 55, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.text(format(new Date(), 'MMM d, yyyy'), pageWidth - margin, 68, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.text('BILLING PERIOD:', pageWidth - margin, 85, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.text(billingPeriod, pageWidth - margin, 98, { align: 'right' });

    // 2. Stakeholder Details (Two Column Layout)
    let currentY = 160;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(83, 142, 194);
    doc.text('FROM:', margin, currentY);
    doc.text('TO:', pageWidth / 2 + 20, currentY);

    doc.setTextColor(0);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text('River Tech Inc.', margin, currentY + 15);
    doc.setFont('helvetica', 'normal');
    doc.text('SEC Reg #: 202406123456', margin, currentY + 27);
    doc.text('Filinvest Axis Tower 1, Alabang', margin, currentY + 39);
    doc.text('customers@riverph.com', margin, currentY + 51);

    doc.setFont('helvetica', 'bold');
    doc.text(user.businessName || 'N/A', pageWidth / 2 + 20, currentY + 15);
    doc.setFont('helvetica', 'normal');
    
    const address = user.address || 'No address provided';
    const addressLines = doc.splitTextToSize(address, pageWidth / 2 - 60);
    doc.text(addressLines, pageWidth / 2 + 20, currentY + 27);
    
    const nextY = currentY + 27 + (addressLines.length * 12);
    doc.text(`Client ID: ${user.clientId || 'N/A'}`, pageWidth / 2 + 20, nextY);
    doc.text(user.email || '', pageWidth / 2 + 20, nextY + 12);

    currentY = nextY + 40;

    const renderTable = (title: string, head: any[], body: any[][], startY: number, foot?: any[]) => {
        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(83, 142, 194);
        doc.text(title, margin, startY);
        
        autoTable(doc, {
            head: head,
            body: body,
            foot: foot,
            startY: startY + 10,
            theme: 'striped',
            headStyles: { fillColor: [83, 142, 194], textColor: 255, fontStyle: 'bold', fontSize: 9 },
            footStyles: { fillColor: [240, 240, 240], textColor: 0, fontStyle: 'bold', fontSize: 9 },
            bodyStyles: { fontSize: 8, cellPadding: 6 },
            margin: { left: margin, right: margin },
        });
        return (doc as any).lastAutoTable.finalY + 30;
    };

    if (isParent && transactions) {
        const totalCredits = transactions.filter(t => t.type === 'Credit').reduce((sum, t) => sum + t.amountCredits, 0);
        const totalDebits = transactions.filter(t => t.type === 'Debit').reduce((sum, t) => sum + (t.amountCredits || 0), 0);
        const finalBalance = user.topUpBalanceCredits || 0;
        const summaryBody = [
            ['Total Credits (Top-Ups)', `P ${totalCredits.toLocaleString()}`],
            ['Total Debits (Branch Consumption)', `P ${totalDebits.toLocaleString()}`],
            ['Final Balance', `P ${finalBalance.toLocaleString()}`]
        ];
        currentY = renderTable('Financial Summary', [['Description', 'Amount']], summaryBody, currentY);
    }

    if (user.customPlanDetails) {
        const eq = user.customPlanDetails;
        const equipmentBody = [];
        if (eq.gallonQuantity) equipmentBody.push(['5-Gallon Reusable Containers', eq.gallonQuantity, `P ${eq.gallonPrice || 0}`, eq.gallonPaymentType || 'Monthly', `P ${(eq.gallonPrice || 0).toLocaleString()}`]);
        if (eq.dispenserQuantity) equipmentBody.push(['Premium Hot & Cold Water Dispenser', eq.dispenserQuantity, `P ${eq.dispenserPrice || 0}`, eq.dispenserPaymentType || 'Monthly', `P ${(eq.dispenserPrice || 0).toLocaleString()}`]);
        if (eq.sanitationPrice) equipmentBody.push(['Professional Monthly Sanitation', '1', `P ${eq.sanitationPrice || 0}`, eq.sanitationPaymentType || 'Monthly', `P ${(eq.sanitationPrice || 0).toLocaleString()}`]);
        if (equipmentBody.length > 0) currentY = renderTable('Equipment & Services Summary', [['Service Item', 'Qty', 'Unit Price', 'Frequency', 'Subtotal']], equipmentBody, currentY);
    }

    if (sanitationVisits.length > 0) {
        const sanitationBody = sanitationVisits.map(v => [format(toSafeDate(v.scheduledDate), 'PP'), v.status, v.assignedTo, getSanitationPassRate(v)]);
        currentY = renderTable('Office Sanitation Logs', [["Scheduled Date", "Status", "Quality Officer", "Score Rate"]], sanitationBody, currentY);
    }

    if (complianceReports.length > 0) {
        const complianceBody = complianceReports.map(r => [r.name, r.date ? format(toSafeDate(r.date), 'MMM yyyy') : 'N/A', r.status]);
        currentY = renderTable('Water Quality & Station Compliance', [["Report Name", "Valid Period", "Status"]], complianceBody, currentY);
    }

    const statement = buildStatement({
        deliveries,
        invoice: (invoice as StatementInvoiceInput | null | undefined) || null,
        pricePerLiter,
        isConsumptionBased: user.plan?.isConsumptionBased !== false,
    });

    if (statement.rows.length > 0) {
        const branchMap = (branches || []).reduce((map, b) => ({ ...map, [b.id]: b.businessName }), {} as Record<string, string>);
        const deliveryHead = isParent ? [["Ref ID", "Date", "Branch", "Qty", "Price/Unit", "Volume", "Amount"]] : [["Ref ID", "Date", "Qty", "Price/Unit", "Volume", "Amount", "Status"]];

        const deliveryBody = statement.rows.map(row => {
            const d = row.delivery;
            return [
                d.id,
                format(toSafeDate(d.date), 'MMM d, yyyy'),
                ...(isParent ? [branchMap[d.userId] || d.userId] : []),
                row.containers,
                `P ${pricePerContainer.toFixed(2)}`,
                `${row.liters.toFixed(1)} L`,
                money(row.amount),
                ...(isParent ? [] : [d.status])
            ];
        });

        const summaryFoot = [[
            { content: 'TOTAL CONSUMPTION', colSpan: isParent ? 3 : 2, styles: { fontStyle: 'bold', halign: 'right' } },
            { content: statement.containers.toString(), styles: { fontStyle: 'bold' } },
            { content: '' },
            { content: `${statement.liters.toFixed(1)} L`, styles: { fontStyle: 'bold' } },
            { content: money(statement.waterTotal), styles: { fontStyle: 'bold' } },
            ...(isParent ? [] : [{ content: '' }])
        ]];

        currentY = renderTable('Water Refill Logs', deliveryHead, deliveryBody, currentY, summaryFoot);
    }

    if (invoice) {
        // Same lines as the invoice: water, plan/equipment fees, discounts, adjustments and carry-overs.
        const summaryBody = statement.lines.map(line => [line.label, money(line.amount)]);
        const summaryFoot = [[
            { content: 'TOTAL AMOUNT DUE', styles: { fontStyle: 'bold' } },
            { content: money(statement.total), styles: { fontStyle: 'bold' } },
        ]];
        currentY = renderTable('Statement Summary', [['Description', 'Amount']], summaryBody, currentY, summaryFoot);
    }

    if (statement.rows.length > 0 || invoice) {
        const vatBase = invoice ? statement.total : statement.waterTotal;
        const vatAmount = vatBase * (12/112);
        doc.setFontSize(8);
        doc.setFont('helvetica', 'italic');
        doc.setTextColor(150);
        doc.text(`VAT (12% Included): ${money(vatAmount)}`, pageWidth - margin, (doc as any).lastAutoTable.finalY + 15, { align: 'right' });
    }

    doc.save(`SOA_${user.businessName?.replace(/\s/g, '_')}_${billingPeriod.replace(/\s/g, '-')}.pdf`);
};

interface InvoicePDFProps {
    user: AppUser;
    invoice: Payment;
    totalContainers?: number;
    /** The customer's deliveries (any range); the ones in the invoice's period become the water line. */
    deliveries?: Delivery[] | null;
}

export const generateInvoicePDF = async ({ user, invoice, totalContainers, deliveries }: InvoicePDFProps) => {
    const periodDeliveries = deliveriesForInvoice(invoice, deliveries);
    const statement = buildStatement({
        deliveries: periodDeliveries,
        invoice: invoice as StatementInvoiceInput,
        pricePerLiter: user.plan?.price || 0,
        isConsumptionBased: user.plan?.isConsumptionBased !== false,
    });
    const containers = deliveries ? statement.containers : totalContainers;
    const doc = new jsPDF('p', 'pt');
    const pageWidth = doc.internal.pageSize.width;
    const margin = 40;
    
    // Header (Solid Blue Banner)
    doc.setFillColor(83, 142, 194); 
    doc.rect(0, 0, pageWidth, 100, 'F');
    
    doc.setFontSize(22); 
    doc.setFont('helvetica', 'bold'); 
    doc.setTextColor(255, 255, 255); 
    doc.text('River Tech Inc.', margin, 55);
    doc.setFontSize(12); 
    doc.text('Invoice Receipt', margin, 75);
    
    let lastY = 140; 
    const invoiceDate = toSafeDate(invoice.date);
    
    // Metadata
    doc.setTextColor(0); 
    doc.setFontSize(10); 
    doc.setFont('helvetica', 'bold'); 
    doc.text('Invoice #:', margin, lastY); 
    doc.setFont('helvetica', 'normal'); 
    doc.text(invoice.id, margin + 80, lastY);
    
    doc.setFont('helvetica', 'bold'); 
    doc.text('Date:', margin, lastY + 15); 
    doc.setFont('helvetica', 'normal'); 
    doc.text(format(invoiceDate, 'MMMM d, yyyy'), margin + 80, lastY + 15);
    
    // Bill From & Bill To
    lastY += 50; 
    doc.setFont('helvetica', 'bold'); 
    doc.setTextColor(83, 142, 194); 
    doc.text('BILL FROM:', margin, lastY); 
    doc.text('BILL TO:', pageWidth / 2 + 20, lastY); 

    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal'); 
    doc.setTextColor(0);
    
    // From Column
    doc.setFont('helvetica', 'bold');
    doc.text('River Tech Inc.', margin, lastY + 15);
    doc.setFont('helvetica', 'normal');
    doc.text('SEC Reg #: 202406123456', margin, lastY + 27);
    doc.text('Filinvest Axis Tower 1, Alabang', margin, lastY + 39);
    doc.text('customers@riverph.com', margin, lastY + 51);

    // To Column
    doc.setFont('helvetica', 'bold');
    doc.text(user.businessName || 'N/A', pageWidth / 2 + 20, lastY + 15); 
    doc.setFont('helvetica', 'normal');
    const address = user.address || 'No address provided';
    const addressLines = doc.splitTextToSize(address, pageWidth / 2 - 60);
    doc.text(addressLines, pageWidth / 2 + 20, lastY + 27);
    const nextY = lastY + 27 + (addressLines.length * 12);
    doc.text(`Client ID: ${user.clientId || 'N/A'}`, pageWidth / 2 + 20, nextY); 
    doc.text(user.email || '', pageWidth / 2 + 20, nextY + 12);
    
    lastY = Math.max(lastY + 70, nextY + 30);
    
    autoTable(doc, {
        startY: lastY,
        head: [["Description", "Amount"]],
        body: statement.lines
            .filter(line => line.kind !== 'water' || deliveries)
            .map(line => [
                line.kind === 'water'
                    ? `${line.label} (${statement.deliveryCount} ${statement.deliveryCount === 1 ? 'delivery' : 'deliveries'}, ${statement.containers} containers, ${statement.liters.toFixed(1)} L)`
                    : line.label,
                money(line.amount),
            ])
            .concat(deliveries ? [] : [[invoice.description, money(statement.total)]]),
        theme: 'striped',
        headStyles: { fillColor: [83, 142, 194], textColor: 255, fontStyle: 'bold' },
        margin: { left: margin, right: margin },
    });
    
    const summaryX = pageWidth - margin - 200; 
    const total = statement.total;
    const vatIncluded = total * (12 / 112);
    lastY = (doc as any).lastAutoTable.finalY + 30;
    
    const totals = [
        ['Subtotal (VAT Included)', money(total)],
        ['VAT (12% Included)', money(vatIncluded)],
        ...(containers !== undefined ? [['Total Volume', `${containers} Containers`]] : []),
        [invoice.status === 'Paid' ? 'Total Paid' : 'Amount Due', money(total)]
    ];
    
    doc.setFontSize(10);
    totals.forEach((total, index) => {
        doc.setFont('helvetica', index === totals.length - 1 ? 'bold' : 'normal');
        doc.text(total[0], summaryX, lastY + (index * 18)); 
        doc.text(total[1], pageWidth - margin, lastY + (index * 18), { align: 'right'});
    });
    
    doc.save(`Invoice_${invoice.id}.pdf`);
};
