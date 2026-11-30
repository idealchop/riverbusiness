"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateDeliveryReceiptPDF = generateDeliveryReceiptPDF;
exports.generateSOAPDF = generateSOAPDF;
exports.generateInvoiceReceiptPDF = generateInvoiceReceiptPDF;
exports.generatePayslipPDF = generatePayslipPDF;
exports.sendStatementForInvoice = sendStatementForInvoice;
const app_1 = require("firebase-admin/app");
const storage_1 = require("firebase-admin/storage");
const firestore_1 = require("firebase-admin/firestore");
const auth_1 = require("firebase-admin/auth");
const logger = __importStar(require("firebase-functions/logger"));
const functions = __importStar(require("firebase-functions"));
const pdfkit_1 = __importDefault(require("pdfkit"));
const date_fns_1 = require("date-fns");
const billing_period_1 = require("./billing-period");
// Initialize Firebase Admin SDK first
(0, app_1.initializeApp)();
const storage_2 = require("firebase-functions/v2/storage");
const firestore_2 = require("firebase-functions/v2/firestore");
const function_runtime_1 = require("./function-runtime");
const statement_1 = require("./statement");
const email_1 = require("./email");
const app_links_1 = require("./app-links");
const workspace_files_1 = require("./workspace-files");
const billing_1 = require("./billing");
const BRAND_PRIMARY = '#538ec2';
const LITER_RATIO = 19.5;
const toSafeDate = (val) => {
    if (!val)
        return new Date();
    if (val instanceof firestore_1.Timestamp)
        return val.toDate();
    if (val instanceof Date)
        return val;
    if (typeof val === 'object' && 'seconds' in val)
        return new Date(val.seconds * 1000);
    const d = new Date(val);
    return isNaN(d.getTime()) ? new Date() : d;
};
/**
 * Creates a notification document in a user's notification subcollection.
 */
async function createNotification(userId, notificationData) {
    if (!userId)
        return;
    const db = (0, function_runtime_1.getDb)();
    const notification = Object.assign(Object.assign({}, notificationData), { userId, date: firestore_1.FieldValue.serverTimestamp(), isRead: false });
    try {
        await db.collection('users').doc(userId).collection('notifications').add(notification);
        logger.info(`Notification created for user ${userId}: ${notificationData.title}`);
    }
    catch (error) {
        logger.error(`Failed to create notification for user ${userId}`, error);
    }
}
/**
 * Determines the recipients for automated emails.
 * Prioritizes notificationEmails array, falls back to login email.
 */
function getRecipients(user) {
    if (user.notificationEmails && Array.isArray(user.notificationEmails) && user.notificationEmails.length > 0) {
        return user.notificationEmails;
    }
    return user.email ? [user.email] : [];
}
/**
 * Determines the CC list specifically for Financial documents (SOA, Invoices, Billing).
 * Client SC2500000001 (NEW BIG 4 J) gets specialized CC for these types only.
 */
function getFinancialCCList(clientId) {
    if (clientId === 'SC2500000001') {
        return ['cavatan.jheck@gmail.com'];
    }
    return [];
}
/**
 * Determines the BCC list. Admin team is always BCC'd for privacy.
 */
function getBCCList() {
    return ['support@riverph.com', 'jayvee@riverph.com', 'jimboy@riverph.com'];
}
const getSanitationPassRate = (v) => {
    if (!v.dispenserReports || v.dispenserReports.length === 0)
        return 'N/A';
    let total = 0;
    let passed = 0;
    v.dispenserReports.forEach(r => {
        if (r.checklist) {
            total += r.checklist.length;
            passed += r.checklist.filter(item => item.checked).length;
        }
    });
    return total > 0 ? `${Math.round((passed / total) * 100)}%` : 'N/A';
};
/**
 * Generates a professional Delivery Receipt PDF.
 */
async function generateDeliveryReceiptPDF(user, delivery) {
    return new Promise((resolve, reject) => {
        const doc = new pdfkit_1.default({ margin: 40 });
        const chunks = [];
        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', (err) => reject(err));
        const margin = 40;
        const liters = delivery.liters || (delivery.volumeContainers * LITER_RATIO);
        // Header
        doc.fillColor(BRAND_PRIMARY).rect(0, 0, 800, 100).fill();
        doc.fillColor('#ffffff').fontSize(20).font('Helvetica-Bold').text('River Philippines', margin, 40);
        doc.fontSize(12).font('Helvetica').text('Delivery Receipt & Confirmation', margin, 68);
        // Meta Info
        doc.fillColor('#000000').moveDown(4);
        const topY = doc.y;
        doc.fontSize(10).font('Helvetica-Bold').text('Tracking #:', margin, topY);
        doc.font('Helvetica').text(delivery.id, margin + 80, topY);
        doc.font('Helvetica-Bold').text('Date:', margin, topY + 15);
        doc.font('Helvetica').text((0, billing_period_1.formatManilaDate)(delivery.date, 'long'), margin + 80, topY + 15);
        // Client Info
        doc.moveDown(2);
        const stakeholderY = doc.y;
        doc.fontSize(10).font('Helvetica-Bold').fillColor(BRAND_PRIMARY).text('DELIVERED TO:', margin, stakeholderY);
        doc.fillColor('#000000').fontSize(11).font('Helvetica-Bold').text(user.businessName || 'N/A', margin, stakeholderY + 15);
        doc.fontSize(9).font('Helvetica').text(user.address || 'N/A', margin, stakeholderY + 28, { width: 500 });
        doc.text(`Client ID: ${user.clientId || 'N/A'}`, margin, doc.y + 2);
        // Logistics Table
        doc.moveDown(3);
        const tableTop = doc.y;
        doc.rect(margin, tableTop, 530, 20).fill(BRAND_PRIMARY);
        doc.fillColor('#ffffff').fontSize(9).font('Helvetica-Bold');
        doc.text('Logistics Item', margin + 5, tableTop + 6);
        doc.text('Quantity', margin + 250, tableTop + 6);
        doc.text('Volume (Liters)', margin + 350, tableTop + 6, { align: 'right', width: 120 });
        doc.y = tableTop + 25;
        doc.fillColor('#000000').font('Helvetica').fontSize(10);
        doc.text('5-Gallon Water Container Refill', margin + 5, doc.y);
        doc.text(delivery.volumeContainers.toString(), margin + 250, doc.y - 12);
        doc.text(`${liters.toFixed(1)} L`, margin + 350, doc.y - 12, { align: 'right', width: 120 });
        // Footer
        doc.moveDown(4);
        doc.fontSize(8).font('Helvetica-Oblique').fillColor('#64748b').text('The platform to run essential needs for business workforce.', margin, doc.y, { align: 'center', width: 530 });
        doc.end();
    });
}
/**
 * Generates a high-fidelity PDF Statement of Account.
 */
async function generateSOAPDF(user, period, deliveries, sanitation, compliance, transactions, invoice, options = {}) {
    return new Promise(async (resolve, reject) => {
        var _a, _b, _c;
        const doc = new pdfkit_1.default({ margin: 40 });
        const chunks = [];
        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', (err) => reject(err));
        const pageWidth = 612;
        const margin = 40;
        // 1. High-Fidelity Header (Solid Blue Banner)
        doc.fillColor(BRAND_PRIMARY).rect(0, 0, 800, 120).fill();
        const pricePerLiter = ((_a = user.plan) === null || _a === void 0 ? void 0 : _a.price) || 0;
        const pricePerContainer = pricePerLiter * LITER_RATIO;
        // Left Side Header Text
        doc.fillColor('#ffffff').fontSize(22).font('Helvetica-Bold').text('River Philippines', margin, 45);
        doc.fontSize(14).text(options.updated ? 'Statement of Account (Updated)' : 'Statement of Account', margin, 72);
        doc.fontSize(10).font('Helvetica').text(`Plan: ${((_b = user.plan) === null || _b === void 0 ? void 0 : _b.name) || 'N/A'}`, margin, 92);
        // Right Side Banner Metadata
        doc.fontSize(10).font('Helvetica-Bold').text('STATEMENT DATE:', margin, 45, { align: 'right', width: 530 });
        doc.font('Helvetica').text((0, date_fns_1.format)(new Date(), 'MMM d, yyyy'), margin, 58, { align: 'right', width: 530 });
        doc.font('Helvetica-Bold').text('BILLING PERIOD:', margin, 75, { align: 'right', width: 530 });
        doc.font('Helvetica').text(period, margin, 88, { align: 'right', width: 530 });
        doc.fillColor('#000000').moveDown(4.5);
        // 2. Stakeholder Details (Two Column Layout)
        const topOfDetails = doc.y;
        doc.fontSize(10).font('Helvetica-Bold').fillColor(BRAND_PRIMARY).text('FROM:', margin, topOfDetails);
        doc.text('TO:', pageWidth / 2 + 20, topOfDetails);
        doc.fillColor('#000000').fontSize(9).font('Helvetica-Bold');
        doc.text('River Tech Inc.', margin, topOfDetails + 15);
        doc.font('Helvetica').text('SEC Reg #: 202406123456', margin, topOfDetails + 27);
        doc.text('Filinvest Axis Tower 1, Alabang', margin, topOfDetails + 39);
        doc.text('customers@riverph.com', margin, topOfDetails + 51);
        doc.font('Helvetica-Bold').text(user.businessName || 'N/A', pageWidth / 2 + 20, topOfDetails + 15);
        doc.font('Helvetica').text(user.address || 'N/A', pageWidth / 2 + 20, topOfDetails + 27, { width: pageWidth / 2 - 60 });
        const idY = doc.y + 2;
        doc.text(`Client ID: ${user.clientId || 'N/A'}`, pageWidth / 2 + 20, idY);
        doc.text(user.email || '', pageWidth / 2 + 20, idY + 12);
        doc.moveDown(3);
        const drawTable = (title, headers, rows) => {
            if (rows.length === 0)
                return;
            if (doc.y > 650)
                doc.addPage();
            doc.moveDown(1);
            doc.fontSize(11).font('Helvetica-Bold').fillColor(BRAND_PRIMARY).text(title, margin);
            doc.moveDown(0.5);
            const tableTop = doc.y;
            const colWidth = 530 / headers.length;
            doc.rect(margin, tableTop, 530, 20).fill(BRAND_PRIMARY);
            doc.fillColor('#ffffff').fontSize(9).font('Helvetica-Bold');
            headers.forEach((h, i) => {
                doc.text(h, margin + (i * colWidth) + 5, tableTop + 6, { width: colWidth - 10 });
            });
            doc.y = tableTop + 20;
            doc.moveDown(0.2);
            doc.fillColor('#000000').font('Helvetica').fontSize(8);
            rows.forEach((row, rowIndex) => {
                if (doc.y > 720) {
                    doc.addPage();
                }
                const rowY = doc.y;
                if (rowIndex % 2 !== 0) {
                    doc.rect(margin, rowY - 2, 530, 15).fill('#f8fafc');
                    doc.fillColor('#000000');
                }
                row.forEach((cell, i) => {
                    doc.text(cell.toString(), margin + (i * colWidth) + 5, rowY, { width: colWidth - 10 });
                });
                doc.moveDown(1.2);
            });
            doc.moveDown(1);
        };
        if (transactions && transactions.length > 0) {
            const totalCredits = transactions.filter(t => t.type === 'Credit').reduce((sum, t) => sum + t.amountCredits, 0);
            const totalDebits = transactions.filter(t => t.type === 'Debit').reduce((sum, t) => sum + (t.amountCredits || 0), 0);
            const finalBalance = user.topUpBalanceCredits || 0;
            const summaryBody = [
                ['Total Credits (Top-Ups)', `P ${totalCredits.toLocaleString()}`],
                ['Total Debits (Branch Consumption)', `P ${totalDebits.toLocaleString()}`],
                ['Final Balance', `P ${finalBalance.toLocaleString()}`]
            ];
            drawTable('Financial Summary', ['Description', 'Amount'], summaryBody);
        }
        if (user.customPlanDetails) {
            const eq = user.customPlanDetails;
            const eqRows = [];
            if (eq.gallonQuantity)
                eqRows.push(['5-Gallon Reusable Containers', eq.gallonQuantity, `P${(eq.gallonPrice || 0).toLocaleString()}`, eq.gallonPaymentType || 'Monthly', `P${(eq.gallonPrice || 0).toLocaleString()}`]);
            if (eq.dispenserQuantity)
                eqRows.push(['Premium Hot & Cold Water Dispenser', eq.dispenserQuantity, `P${(eq.dispenserPrice || 0).toLocaleString()}`, eq.dispenserPaymentType || 'Monthly', `P${(eq.dispenserPrice || 0).toLocaleString()}`]);
            if (eq.sanitationPrice)
                eqRows.push(['Professional Monthly Sanitation', '1', `P${(eq.sanitationPrice || 0).toLocaleString()}`, eq.sanitationPaymentType || 'Monthly', `P${(eq.sanitationPrice || 0).toLocaleString()}`]);
            drawTable('Equipment & Services Summary', ['Service Item', 'Qty', 'Unit Price', 'Frequency', 'Subtotal'], eqRows);
        }
        if (sanitation.length > 0) {
            const sanRows = sanitation.map(s => [
                (0, date_fns_1.format)(toSafeDate(s.scheduledDate), 'PP'),
                s.status,
                s.assignedTo,
                getSanitationPassRate(s)
            ]);
            drawTable('Office Sanitation Logs', ['Date', 'Status', 'Officer', 'Score Rate'], sanRows);
        }
        if (compliance.length > 0) {
            const compRows = compliance.map((c) => [
                c.name,
                c.date ? (0, date_fns_1.format)(toSafeDate(c.date), 'MMM yyyy') : 'N/A',
                c.status
            ]);
            drawTable('Water Quality & Station Compliance', ['Report Name', 'Period', 'Status'], compRows);
        }
        const statement = (0, statement_1.buildStatement)({
            deliveries,
            invoice: invoice || null,
            pricePerLiter,
            isConsumptionBased: ((_c = user.plan) === null || _c === void 0 ? void 0 : _c.isConsumptionBased) !== false,
        });
        const money = (n) => `${Number(n) < 0 ? '-' : ''}P ${Math.abs(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        if (statement.rows.length > 0) {
            const refillRows = statement.rows.map(row => [
                row.delivery.id || '',
                (0, billing_period_1.formatManilaDate)(row.delivery.date, 'medium'),
                row.containers,
                `P${pricePerContainer.toFixed(2)}`,
                `${row.liters.toFixed(1)}L`,
                money(row.amount),
                row.delivery.status || '',
            ]);
            drawTable('Water Refill Logs', ['Ref ID', 'Date', 'Qty', 'Price/Unit', 'Volume', 'Amount', 'Status'], refillRows);
            if (doc.y > 650)
                doc.addPage();
            const finalY = doc.y;
            doc.fontSize(10).font('Helvetica-Bold').fillColor('#000000').text('TOTAL CONSUMPTION:', margin + 150, finalY);
            doc.text(statement.containers.toString(), margin + 280, finalY);
            doc.text(`${statement.liters.toFixed(1)} L`, margin + 360, finalY);
            doc.text(money(statement.waterTotal), margin + 440, finalY);
            doc.moveDown(1);
        }
        // Statement summary: water plus every invoice line, totalling the invoice amount.
        if (invoice) {
            const summaryRows = statement.lines.map(line => [line.label, money(line.amount)]);
            drawTable('Statement Summary', ['Description', 'Amount'], summaryRows);
            if (doc.y > 680)
                doc.addPage();
            const totalY = doc.y;
            doc.fontSize(12).font('Helvetica-Bold').fillColor('#000000').text('TOTAL AMOUNT DUE:', margin + 150, totalY);
            doc.text(money(statement.total), margin + 340, totalY, { width: 190, align: 'right' });
            const vatAmount = statement.total * (12 / 112);
            doc.moveDown(1.5).fontSize(8).font('Helvetica-Oblique').fillColor('#666666');
            doc.text(`VAT (12% Included): P ${vatAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, margin, doc.y, { align: 'right', width: 530 });
            if (invoice === null || invoice === void 0 ? void 0 : invoice.id) {
                doc.text(`Reference: ${invoice.id}`, margin, doc.y + 2, { align: 'right', width: 530 });
            }
        }
        doc.end();
    });
}
/**
 * Generates a high-fidelity PDF Receipt for a specific payment.
 */
async function generateInvoiceReceiptPDF(user, invoice, customAmount, totalContainers) {
    return new Promise(async (resolve, reject) => {
        const doc = new pdfkit_1.default({ margin: 40 });
        const chunks = [];
        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', (err) => reject(err));
        const margin = 40;
        const finalAmount = customAmount !== undefined ? customAmount : invoice.amount;
        // Header (Solid Blue Banner)
        doc.fillColor(BRAND_PRIMARY).rect(0, 0, 800, 100).fill();
        doc.fillColor('#ffffff').fontSize(22).font('Helvetica-Bold').text('River Tech Inc.', margin, 45);
        doc.fontSize(12).font('Helvetica').text('Invoice Receipt', margin, 72);
        doc.fillColor('#000000').moveDown(4);
        // Metadata
        const topY = doc.y;
        doc.fontSize(10).font('Helvetica-Bold').text('Invoice #:', margin, topY);
        doc.font('Helvetica').text(invoice.id, margin + 80, topY);
        doc.font('Helvetica-Bold').text('Date:', margin, topY + 15);
        doc.font('Helvetica').text((0, date_fns_1.format)(toSafeDate(invoice.date), 'MMMM d, yyyy'), margin + 80, topY + 15);
        // Bill From & Bill To
        doc.moveDown(2);
        const stakeholderY = doc.y;
        doc.fontSize(10).font('Helvetica-Bold').fillColor(BRAND_PRIMARY).text('BILL FROM:', margin, stakeholderY);
        doc.text('BILL TO:', 320, stakeholderY);
        doc.fillColor('#000000').fontSize(9).font('Helvetica-Bold');
        doc.text('River Tech Inc.', margin, stakeholderY + 15);
        doc.font('Helvetica').text('SEC Reg #: 202406123456', margin, stakeholderY + 27);
        doc.text('Filinvest Axis Tower 1, Alabang', margin, stakeholderY + 39);
        doc.text('customers@riverph.com', margin, stakeholderY + 51);
        doc.font('Helvetica-Bold').text(user.businessName || 'N/A', 320, stakeholderY + 15);
        doc.font('Helvetica').text(user.address || 'N/A', 320, stakeholderY + 27, { width: 250 });
        doc.text(`Client ID: ${user.clientId || 'N/A'}`, 320, doc.y + 2);
        doc.text(user.email || '', 320, doc.y + 12);
        // Table
        doc.moveDown(3);
        const tableTop = doc.y + 20;
        doc.rect(margin, tableTop, 530, 20).fill(BRAND_PRIMARY);
        doc.fillColor('#ffffff').fontSize(9).font('Helvetica-Bold');
        doc.text('Description', margin + 5, tableTop + 6);
        doc.text('Qty', margin + 300, tableTop + 6);
        doc.text('Amount', margin + 400, tableTop + 6, { align: 'right', width: 100 });
        doc.y = tableTop + 20;
        doc.fillColor('#000000').font('Helvetica').fontSize(9);
        doc.moveDown(0.5);
        const rowY = doc.y;
        doc.text(invoice.description, margin + 5, rowY, { width: 280 });
        doc.text('1', margin + 300, rowY);
        doc.text(`P ${finalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, margin + 400, rowY, { align: 'right', width: 100 });
        // Summary Totals
        doc.moveDown(4);
        const totalsX = 350;
        const vatIncluded = finalAmount * (12 / 112);
        doc.fontSize(10).font('Helvetica').text('Subtotal (VAT Included)', totalsX, doc.y);
        doc.text(`P ${finalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, margin, doc.y - 10, { align: 'right', width: 530 });
        doc.moveDown(0.5);
        doc.text('VAT (12% Included)', totalsX, doc.y);
        doc.text(`P ${vatIncluded.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, margin, doc.y - 10, { align: 'right', width: 530 });
        if (totalContainers !== undefined) {
            doc.moveDown(0.5);
            doc.text('Total Volume', totalsX, doc.y);
            doc.text(`${totalContainers} Containers`, margin, doc.y - 10, { align: 'right', width: 530 });
        }
        doc.moveDown(1);
        doc.font('Helvetica-Bold').text('Total Paid', totalsX, doc.y);
        doc.text(`P ${finalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, margin, doc.y - 10, { align: 'right', width: 530 });
        doc.end();
    });
}
/**
 * Generates an Individual Employee Payslip PDF.
 */
async function generatePayslipPDF(companyName, companyAddress, signatory, item) {
    return new Promise((resolve, reject) => {
        const doc = new pdfkit_1.default({ margin: 40 });
        const chunks = [];
        doc.on('data', (chunk) => chunks.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', (err) => reject(err));
        const margin = 40;
        // Header
        doc.fillColor(BRAND_PRIMARY).rect(0, 0, 800, 120).fill();
        doc.fillColor('#ffffff').fontSize(22).font('Helvetica-Bold').text(companyName, margin, 45);
        doc.fontSize(9).font('Helvetica').text(companyAddress, margin, 75);
        doc.text(`Authorized signatory: ${signatory}`, margin, 87);
        doc.fillColor('#000000').moveDown(6);
        doc.fontSize(16).font('Helvetica-Bold').text('Employee Payslip Certificate', margin);
        doc.moveDown(0.5);
        doc.fontSize(10).font('Helvetica').text(`Statement Period: ${(0, date_fns_1.format)(new Date(item.periodStart), 'MMM d')} - ${(0, date_fns_1.format)(new Date(item.periodEnd), 'MMM d, yyyy')}`);
        doc.text(`Employee: ${item.employeeName}`);
        doc.text(`Reference: ${item.runId}`);
        // Table
        doc.moveDown(2);
        const tableTop = doc.y;
        doc.rect(margin, tableTop, 530, 20).fill(BRAND_PRIMARY);
        doc.fillColor('#ffffff').fontSize(9).font('Helvetica-Bold');
        doc.text('Component', margin + 5, tableTop + 6);
        doc.text('Basis', margin + 200, tableTop + 6);
        doc.text('Amount', margin + 400, tableTop + 6, { align: 'right', width: 120 });
        doc.y = tableTop + 25;
        doc.fillColor('#000000').font('Helvetica').fontSize(10);
        doc.text('Basic Salary', margin + 5, doc.y);
        doc.text(item.type === 'daily' ? `${item.daysWorked} days @ P${item.rate}` : 'Monthly Fixed', margin + 200, doc.y);
        doc.text(`P ${item.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, margin + 400, doc.y, { align: 'right', width: 120 });
        doc.moveDown(4);
        doc.fontSize(8).font('Helvetica-Oblique').fillColor('#64748b').text('This is an individual disbursement record authorized by the company administrator. Authorized for bank confirmation.', margin, doc.y + 40, { align: 'center', width: 530 });
        doc.end();
    });
}
// --- TRIGGERS ---
/**
 * Scheduled function to notify water stations of upcoming auto-refills tomorrow.
 * Runs daily at 9:00 AM.
 */
const notifyStationsOfUpcomingRefills = functions.runWith({
    secrets: ["BREVO_API_KEY"]
}).pubsub.schedule('0 9 * * *').onRun(async (context) => {
    const db = (0, function_runtime_1.getDb)();
    const now = new Date();
    const tomorrow = (0, date_fns_1.addDays)(now, 1);
    const tomorrowDayName = (0, date_fns_1.format)(tomorrow, 'EEEE'); // e.g., "Monday"
    logger.info(`Daily Logistics Pulse: Checking for auto-refills scheduled for tomorrow (${tomorrowDayName})`);
    const usersSnap = await db.collection('users')
        .where('customPlanDetails.autoRefillEnabled', '==', true)
        .where('customPlanDetails.deliveryDay', '==', tomorrowDayName)
        .get();
    if (usersSnap.empty) {
        logger.info("No auto-refills found for tomorrow.");
        return null;
    }
    const promises = usersSnap.docs.map(async (userDoc) => {
        const user = userDoc.data();
        if (!user.assignedWaterStationId)
            return;
        const stationDoc = await db.collection('waterStations').doc(user.assignedWaterStationId).get();
        const station = stationDoc.data();
        if (station === null || station === void 0 ? void 0 : station.email) {
            const template = (0, email_1.getStationRefillNoticeTemplate)(station.name, user.businessName, user.address || 'N/A', tomorrowDayName, user.customPlanDetails.deliveryTime || 'TBD');
            return (0, email_1.sendEmail)({
                to: station.email,
                subject: template.subject,
                text: `Scheduled refill dispatch authorized for ${user.businessName} tomorrow.`,
                html: template.html
            });
        }
        return null;
    });
    await Promise.all(promises);
    return null;
});
/**
 * Frictionless Email Update Sync.
 * Triggered when a user updates their email in Firestore.
 * Background-syncs the new email to Firebase Authentication via Admin SDK.
 */
const onuserupdate = (0, firestore_2.onDocumentUpdated)((0, function_runtime_1.withDatabase)({ document: "users/{userId}" }), async (event) => {
    if (!event.data)
        return;
    const before = event.data.before.data();
    const after = event.data.after.data();
    const userId = event.params.userId;
    // Detect if the email field has changed
    if (before.email !== after.email && after.email) {
        logger.info(`Detected email change for user ${userId}: ${before.email} -> ${after.email}. Syncing to Auth...`);
        try {
            await (0, auth_1.getAuth)().updateUser(userId, { email: after.email });
            logger.info(`Successfully synced new email to Auth for user ${userId}`);
        }
        catch (error) {
            logger.error(`Failed to sync email to Auth for user ${userId}`, error);
        }
    }
    const beforeWorkspace = String(before.companyId || before.clientId || '');
    const afterWorkspace = String(after.companyId || after.clientId || '');
    if (afterWorkspace && afterWorkspace !== beforeWorkspace) {
        await (0, workspace_files_1.syncUserWorkspaceClaim)(userId, after);
    }
});
const onpaymentremindercreate = (0, firestore_2.onDocumentCreated)((0, function_runtime_1.withDatabase)({
    document: "users/{userId}/reminders/{reminderId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    var _a, _b;
    if (!event.data)
        return;
    const userId = event.params.userId;
    const db = (0, function_runtime_1.getDb)();
    const triggerData = event.data.data();
    const { period: selectedPeriod, recipientEmail } = triggerData;
    logger.info(`Reminder trigger ${event.params.reminderId} for user ${userId}. Raw recipient input: ${recipientEmail}`);
    const userDoc = await db.collection('users').doc(userId).get();
    const user = userDoc.data();
    if (!user)
        return;
    // Recipients broadcast
    const targetEmails = recipientEmail ? [recipientEmail] : getRecipients(user);
    if (targetEmails.length === 0) {
        logger.error(`No target email found for reminder trigger ${event.params.reminderId}`);
        return;
    }
    let billingPeriodLabel = 'Full Account History';
    let cycleStart = new Date(0);
    let cycleEnd = (0, date_fns_1.endOfDay)(new Date());
    if (selectedPeriod && selectedPeriod !== 'full') {
        if (selectedPeriod === '2025-12_2026-01') {
            const combined = (0, billing_period_1.billingRangeFromPeriodLabel)('December 2025 - January 2026');
            cycleStart = combined ? combined.start : new Date(0);
            cycleEnd = combined ? combined.end : (0, date_fns_1.endOfDay)(new Date());
            billingPeriodLabel = 'December 2025 - January 2026';
        }
        else {
            const [year, month] = selectedPeriod.split('-').map(Number);
            const range = (0, billing_period_1.manilaMonthRange)(year, month - 1);
            cycleStart = range.start;
            cycleEnd = range.end;
            billingPeriodLabel = (0, billing_period_1.manilaMonthLabel)(year, month - 1);
        }
    }
    const collectionName = user.accountType === 'Parent' ? 'branchDeliveries' : 'deliveries';
    const deliveriesSnap = await db.collection('users').doc(userId).collection(collectionName)
        .where('date', '>=', cycleStart.toISOString())
        .where('date', '<=', cycleEnd.toISOString())
        .get();
    const deliveries = deliveriesSnap.docs.map(d => d.data());
    const sanitationSnap = await db.collection('users').doc(userId).collection('sanitationVisits')
        .where('scheduledDate', '>=', cycleStart.toISOString())
        .where('scheduledDate', '<=', cycleEnd.toISOString())
        .get();
    const sanitation = sanitationSnap.docs.map(d => d.data());
    let complianceReports = [];
    if (user.assignedWaterStationId) {
        const complianceSnap = await db.collection('waterStations').doc(user.assignedWaterStationId).collection('complianceReports').limit(5).get();
        complianceReports = complianceSnap.docs.map(d => d.data());
    }
    let transactions = [];
    if (user.accountType === 'Parent') {
        const transactionsSnap = await db.collection('users').doc(userId).collection('transactions').get();
        transactions = transactionsSnap.docs.map(d => d.data());
    }
    const pricePerLiter = ((_a = user.plan) === null || _a === void 0 ? void 0 : _a.price) || 0;
    // A single period bills from its invoice (deliveries + adjustments); full history has no one invoice.
    let periodInvoice = null;
    if (selectedPeriod && selectedPeriod !== 'full') {
        const paymentsSnap = await db.collection('users').doc(userId).collection('payments').get();
        periodInvoice = (0, statement_1.invoiceForPeriod)(paymentsSnap.docs.map((d) => (Object.assign(Object.assign({}, d.data()), { id: d.id }))), billingPeriodLabel);
    }
    const statement = (0, statement_1.buildStatement)({
        deliveries,
        invoice: periodInvoice,
        pricePerLiter,
        isConsumptionBased: ((_b = user.plan) === null || _b === void 0 ? void 0 : _b.isConsumptionBased) !== false,
    });
    const totalAmount = statement.total;
    const pdfBuffer = await generateSOAPDF(user, billingPeriodLabel, deliveries, sanitation, complianceReports, transactions, periodInvoice);
    const template = (0, email_1.getPaymentReminderTemplate)(user.businessName, totalAmount, billingPeriodLabel, {
        deliveries: statement.deliveryCount,
        containers: statement.containers,
        liters: statement.liters,
    });
    // Email Config - Financial Restriction
    const ccList = getFinancialCCList(user.clientId);
    const bccList = getBCCList();
    try {
        await (0, email_1.sendEmail)({
            to: targetEmails,
            cc: ccList,
            bcc: bccList,
            subject: template.subject,
            text: `Reminder: your ${billingPeriodLabel} statement is ${(0, email_1.formatPeso)(totalAmount)}. The latest PDF is attached. View billing: ${(0, app_links_1.appUrl)(app_links_1.APP_PATHS.billing)}`,
            html: template.html,
            attachments: [{
                    filename: `SOA_${user.businessName.replace(/\s/g, '_')}_${billingPeriodLabel.replace(/\s/g, '-')}.pdf`,
                    content: pdfBuffer
                }]
        });
        logger.info(`Follow-up email with SOA successfully sent to ${targetEmails} for period ${selectedPeriod}. CC: ${ccList}. BCC: ${bccList}`);
    }
    catch (error) {
        logger.error(`Failed to send follow-up to ${targetEmails}`, error);
    }
});
/**
 * Rebuilds and emails the statement of account for ONE invoice from the
 * invoice and deliveries as they are now. Used when deliveries change after the
 * monthly statement went out. Same recipients, CC and BCC as the monthly job.
 */
async function sendStatementForInvoice(userId, invoiceId, options = {}) {
    var _a, _b;
    const db = (0, function_runtime_1.getDb)();
    const userRef = db.collection('users').doc(userId);
    const [userSnap, invoiceSnap] = await Promise.all([userRef.get(), userRef.collection('payments').doc(invoiceId).get()]);
    const user = userSnap.data();
    if (!user)
        throw new Error(`User ${userId} not found.`);
    if (!invoiceSnap.exists)
        throw new Error(`Invoice ${invoiceId} not found for ${userId}.`);
    if (user.accountType === 'Branch')
        throw new Error('Branch statements are covered by the parent account.');
    const invoice = Object.assign(Object.assign({}, invoiceSnap.data()), { id: invoiceSnap.id });
    const period = invoice.billingPeriod || (0, billing_period_1.periodLabelFromText)(invoice.description || '') || '';
    const range = period ? (0, billing_period_1.billingRangeFromPeriodLabel)(period) : null;
    if (!period || !range)
        throw new Error(`Could not work out the billing period of ${invoiceId}.`);
    const deliveriesSnap = await userRef.collection('deliveries')
        .where('date', '>=', range.start.toISOString())
        .where('date', '<=', range.end.toISOString())
        .get();
    const deliveries = deliveriesSnap.docs.map((d) => (Object.assign(Object.assign({}, d.data()), { id: d.data().id || d.id })));
    const statement = (0, statement_1.buildStatement)({
        deliveries,
        invoice,
        pricePerLiter: ((_a = user.plan) === null || _a === void 0 ? void 0 : _a.price) || 0,
        isConsumptionBased: ((_b = user.plan) === null || _b === void 0 ? void 0 : _b.isConsumptionBased) !== false,
    });
    if (!statement.matchesInvoice) {
        throw new Error(`Invoice ${invoiceId} is ${statement.invoiceAmount} but its deliveries and charges add up to ${statement.computedTotal}. Fix the invoice before sending.`);
    }
    const sanitationSnap = await userRef.collection('sanitationVisits')
        .where('scheduledDate', '>=', range.start.toISOString())
        .where('scheduledDate', '<=', range.end.toISOString())
        .get();
    const sanitation = sanitationSnap.docs.map((d) => d.data());
    let compliance = [];
    if (user.assignedWaterStationId) {
        const compSnap = await db.collection('waterStations').doc(user.assignedWaterStationId).collection('complianceReports').limit(5).get();
        compliance = compSnap.docs.map((d) => d.data());
    }
    const to = getRecipients(user);
    if (to.length === 0)
        throw new Error(`No email address on ${userId}.`);
    const cc = getFinancialCCList(user.clientId);
    const bcc = getBCCList();
    const pdfBuffer = await generateSOAPDF(user, period, deliveries, sanitation, compliance, undefined, invoice, { updated: options.updated });
    const summary = { deliveries: statement.deliveryCount, containers: statement.containers, liters: statement.liters };
    const template = options.updated
        ? (0, email_1.getUpdatedStatementTemplate)(user.businessName, invoiceId, statement.total, period, summary, statement.lines)
        : (0, email_1.getNewInvoiceTemplate)(user.businessName, invoiceId, statement.total, period, summary);
    const info = await (0, email_1.sendEmail)({
        to,
        cc,
        bcc,
        subject: template.subject,
        text: `${options.updated ? 'Updated statement' : 'Statement'} for ${period}. Amount due: ${(0, email_1.formatPeso)(statement.total)}. The PDF is attached. View billing: ${(0, app_links_1.appUrl)(app_links_1.APP_PATHS.billing)}`,
        html: template.html,
        attachments: [{
                filename: `SOA_${String(user.businessName || 'River').replace(/\s/g, '_')}_${period.replace(/\s/g, '-')}${options.updated ? '_updated' : ''}.pdf`,
                content: pdfBuffer,
            }],
    });
    return {
        to, cc, bcc,
        subject: template.subject,
        amount: statement.total,
        deliveries: statement.deliveryCount,
        containers: statement.containers,
        liters: statement.liters,
        messageId: (info === null || info === void 0 ? void 0 : info.messageId) || null,
        accepted: ((info === null || info === void 0 ? void 0 : info.accepted) || []).map(String),
        rejected: ((info === null || info === void 0 ? void 0 : info.rejected) || []).map(String),
        response: (info === null || info === void 0 ? void 0 : info.response) || null,
    };
}
/** Only admin@riverph.com (from Firebase Auth, not the editable profile) or a privileged server/IAM write may resend. */
async function statementResendAllowed(authType, authId) {
    if (authType === 'app_user') {
        if (!authId)
            return false;
        try {
            const record = await (0, auth_1.getAuth)().getUser(authId);
            return (record.email || '').toLowerCase() === 'admin@riverph.com';
        }
        catch (_a) {
            return false;
        }
    }
    // Security rules block unauthenticated client writes; anything else here bypassed rules with IAM.
    return authType !== 'unauthenticated' && authType !== 'api_key';
}
/**
 * users/{userId}/statementResends/{requestId} { invoiceId, updated?: boolean }
 * Sends once: the request is claimed in a transaction and the result is written back.
 */
const onstatementresendcreate = (0, firestore_2.onDocumentCreatedWithAuthContext)((0, function_runtime_1.withDatabase)({
    document: "users/{userId}/statementResends/{requestId}",
    secrets: ["BREVO_API_KEY"],
}), async (event) => {
    if (!event.data)
        return;
    const ref = event.data.ref;
    const { userId, requestId } = event.params;
    const request = event.data.data() || {};
    const invoiceId = String(request.invoiceId || '');
    if (!(await statementResendAllowed(event.authType, event.authId))) {
        logger.warn(`Statement resend ${requestId} for ${userId} refused (authType=${event.authType}).`);
        await ref.set({ status: 'refused', error: 'Only an admin can resend a statement.', finishedAt: firestore_1.FieldValue.serverTimestamp() }, { merge: true });
        return;
    }
    if (!invoiceId) {
        await ref.set({ status: 'failed', error: 'invoiceId is required.', finishedAt: firestore_1.FieldValue.serverTimestamp() }, { merge: true });
        return;
    }
    const claimed = await (0, function_runtime_1.getDb)().runTransaction(async (tx) => {
        var _a;
        const snap = await tx.get(ref);
        if ((_a = snap.data()) === null || _a === void 0 ? void 0 : _a.status)
            return false;
        tx.set(ref, { status: 'sending', startedAt: firestore_1.FieldValue.serverTimestamp() }, { merge: true });
        return true;
    });
    if (!claimed)
        return;
    try {
        const result = await sendStatementForInvoice(userId, invoiceId, { updated: request.updated !== false });
        logger.info(`Statement resend ${requestId}: ${invoiceId} ${result.amount} sent to ${result.to.join(',')} cc ${result.cc.join(',')} bcc ${result.bcc.join(',')}. MessageID ${result.messageId}. Accepted ${result.accepted.join(',')}. Rejected ${result.rejected.join(',')}.`);
        await ref.set({ status: 'sent', result, finishedAt: firestore_1.FieldValue.serverTimestamp() }, { merge: true });
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error(`Statement resend ${requestId} for ${invoiceId} failed: ${message}`);
        await ref.set({ status: 'failed', error: message, finishedAt: firestore_1.FieldValue.serverTimestamp() }, { merge: true });
    }
});
/**
 * Manual Receipt Trigger
 */
const onmanualreceiptcreate = (0, firestore_2.onDocumentCreated)((0, function_runtime_1.withDatabase)({
    document: "users/{userId}/receiptRequests/{requestId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    if (!event.data)
        return;
    const userId = event.params.userId;
    const requestData = event.data.data();
    const db = (0, function_runtime_1.getDb)();
    logger.info(`Manual Receipt Triggered for user ${userId}, invoice ${requestData.invoiceId}`);
    const userDoc = await db.collection('users').doc(userId).get();
    const userData = userDoc.data();
    if (!userData)
        return;
    // Recipients broadcast
    const targetEmails = (requestData.recipientEmail && requestData.recipientEmail.includes('@'))
        ? [requestData.recipientEmail]
        : getRecipients(userData);
    if (targetEmails.length === 0)
        return;
    const invoiceDoc = await db.collection('users').doc(userId).collection('payments').doc(requestData.invoiceId).get();
    const invoiceData = invoiceDoc.data();
    if (!invoiceData)
        return;
    let totalContainers = 0;
    try {
        const invoiceDate = toSafeDate(invoiceData.date);
        let cycleStart, cycleEnd;
        const periodLabel = invoiceData.billingPeriod || (0, billing_period_1.periodLabelFromText)(invoiceData.description || '');
        const periodRange = periodLabel ? (0, billing_period_1.billingRangeFromPeriodLabel)(periodLabel) : null;
        if (periodRange) {
            cycleStart = periodRange.start;
            cycleEnd = periodRange.end;
        }
        else {
            const window = (0, billing_period_1.billingWindowForRun)(invoiceDate);
            cycleStart = window.skip ? invoiceDate : window.start;
            cycleEnd = window.skip ? invoiceDate : window.end;
        }
        const collectionName = userData.accountType === 'Parent' ? 'branchDeliveries' : 'deliveries';
        const deliveriesSnap = await db.collection('users').doc(userId).collection(collectionName)
            .where('date', '>=', cycleStart.toISOString())
            .where('date', '<=', cycleEnd.toISOString())
            .get();
        totalContainers = deliveriesSnap.docs.reduce((sum, d) => sum + (d.data().volumeContainers || 0), 0);
    }
    catch (e) {
        logger.error("Failed to calculate containers for receipt", e);
    }
    try {
        const receiptPdf = await generateInvoiceReceiptPDF(userData, invoiceData, requestData.amount, totalContainers);
        const template = (0, email_1.getPaymentStatusTemplate)(userData.businessName, invoiceData.id, requestData.amount, 'Paid');
        // Email Config - Financial Restriction
        const ccList = getFinancialCCList(userData.clientId);
        const bccList = getBCCList();
        await (0, email_1.sendEmail)({
            to: targetEmails,
            cc: ccList,
            bcc: bccList,
            subject: template.subject,
            text: `Payment of ${(0, email_1.formatPeso)(requestData.amount)} received for ${invoiceData.id}. Your receipt is attached. View billing: ${(0, app_links_1.appUrl)(app_links_1.APP_PATHS.billing)}`,
            html: template.html,
            attachments: [{
                    filename: `Receipt_${invoiceData.id}.pdf`,
                    content: receiptPdf
                }]
        });
        await event.data.ref.update({ status: 'completed' });
        logger.info(`Manual receipt dispatched to ${targetEmails}. BCC: ${bccList}`);
    }
    catch (error) {
        logger.error(`Failed to generate/send manual receipt for user ${userId}`, error);
    }
});
const onpaysliprequestcreate = (0, firestore_2.onDocumentCreated)((0, function_runtime_1.withDatabase)({
    document: "hr_companies/{companyId}/payslipRequests/{requestId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    if (!event.data)
        return;
    const { companyId, requestId } = event.params;
    const requestData = event.data.data();
    const db = (0, function_runtime_1.getDb)();
    logger.info(`Processing payslip request ${requestId} for company ${companyId}`);
    // Fetch company info (from owner user)
    const ownerSnap = await db.collection('users').where('companyId', '==', companyId).where('hrRole', '==', 'owner').limit(1).get();
    if (ownerSnap.empty) {
        logger.error(`Owner for company ${companyId} not found`);
        return;
    }
    const ownerData = ownerSnap.docs[0].data();
    const companyName = ownerData.businessName || 'River Philippines';
    const companyAddress = ownerData.address || 'Authorized Entity';
    // Fetch employee info
    const employeeDoc = await db.collection('users').doc(requestData.employeeId).get();
    if (!employeeDoc.exists) {
        logger.error(`Employee ${requestData.employeeId} not found`);
        return;
    }
    const employeeData = employeeDoc.data();
    const recipientEmail = employeeData === null || employeeData === void 0 ? void 0 : employeeData.email;
    if (!recipientEmail) {
        logger.error(`Recipient email missing for employee ${requestData.employeeId}`);
        return;
    }
    const period = `${(0, date_fns_1.format)(new Date(requestData.periodStart), 'MMM d')} - ${(0, date_fns_1.format)(new Date(requestData.periodEnd), 'MMM d, yyyy')}`;
    try {
        const pdfBuffer = await generatePayslipPDF(companyName, companyAddress, requestData.adminName, requestData);
        const template = (0, email_1.getEmployeePayslipTemplate)(requestData.employeeName, companyName, period, requestData.amount);
        await (0, email_1.sendEmail)({
            to: recipientEmail,
            subject: template.subject,
            text: `Your payslip for ${period} is ready.`,
            html: template.html,
            attachments: [{
                    filename: `Payslip_${requestData.employeeName.replace(/\s/g, '_')}_${requestData.runId}.pdf`,
                    content: pdfBuffer
                }]
        });
        await event.data.ref.update({ status: 'completed', dispatchedAt: firestore_1.FieldValue.serverTimestamp() });
        logger.info(`Payslip dispatched to ${recipientEmail}`);
    }
    catch (error) {
        logger.error(`Failed to process payslip request ${requestId}`, error);
    }
});
const onunclaimedprofilecreate = (0, firestore_2.onDocumentCreated)((0, function_runtime_1.withDatabase)({
    document: "unclaimedProfiles/{clientId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    var _a, _b, _c;
    if (!event.data)
        return;
    const profile = event.data.data();
    if (!profile.businessEmail)
        return;
    const planName = `${profile.clientType || ''} - ${((_a = profile.plan) === null || _a === void 0 ? void 0 : _a.name) || ''}`;
    const schedule = `${((_b = profile.customPlanDetails) === null || _b === void 0 ? void 0 : _b.deliveryDay) || 'TBD'} / ${((_c = profile.customPlanDetails) === null || _c === void 0 ? void 0 : _c.deliveryFrequency) || 'TBD'}`;
    const template = (0, email_1.getWelcomeUnclaimedTemplate)(profile.businessName || profile.name || 'Valued Client', profile.clientId, planName, profile.address || 'N/A', schedule);
    // No CC for operational/general notifications for New BIG 4 J
    const bccList = getBCCList();
    try {
        await (0, email_1.sendEmail)({
            to: profile.businessEmail,
            bcc: bccList,
            subject: template.subject,
            text: `Welcome to River. Your Client ID is ${profile.clientId}. Activate your account: ${(0, app_links_1.appUrl)(app_links_1.APP_PATHS.claimAccount)}`,
            html: template.html
        });
    }
    catch (error) {
        logger.error(`Failed welcome email`, error);
    }
});
const onunclaimedemployeecreate = (0, firestore_2.onDocumentCreated)((0, function_runtime_1.withDatabase)({
    document: "unclaimedEmployees/{inviteId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    if (!event.data)
        return;
    const invite = event.data.data();
    const db = (0, function_runtime_1.getDb)();
    const companyId = invite.companyId;
    let businessName = invite.inviterBusinessName || "your company";
    if (!invite.inviterBusinessName) {
        const companyDoc = await db.collection('users').where('clientId', '==', companyId).limit(1).get();
        if (!companyDoc.empty) {
            businessName = companyDoc.docs[0].data().businessName;
        }
    }
    const signupUrl = (0, app_links_1.appUrl)(`${app_links_1.APP_PATHS.signup}?email=${encodeURIComponent(invite.email)}&type=employee`);
    const template = (0, email_1.getEmployeeInvitationTemplate)(invite.name, businessName, signupUrl);
    if (invite.email) {
        try {
            await (0, email_1.sendEmail)({
                to: invite.email,
                bcc: getBCCList(),
                subject: template.subject,
                text: `You've been invited to join ${businessName} on River Business. Sign up here: ${signupUrl}`,
                html: template.html
            });
            logger.info(`Invitation email dispatched to ${invite.email}`);
        }
        catch (error) {
            logger.error(`Failed to send employee invitation email`, error);
        }
    }
});
const ondeliverycreate = (0, firestore_2.onDocumentCreated)((0, function_runtime_1.withDatabase)({
    document: "users/{userId}/deliveries/{deliveryId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    if (!event.data)
        return;
    const userId = event.params.userId;
    const deliveryId = event.params.deliveryId;
    const delivery = event.data.data();
    const db = (0, function_runtime_1.getDb)();
    const userDoc = await db.collection("users").doc(userId).get();
    const userData = userDoc.data();
    await createNotification(userId, { type: 'delivery', title: 'Delivery Scheduled', description: `Delivery of ${delivery.volumeContainers} containers scheduled.`, data: { deliveryId } });
    const targetEmails = getRecipients(userData);
    if (targetEmails.length > 0 && delivery.status === 'Delivered') {
        const template = (0, email_1.getDeliveryStatusTemplate)(userData.businessName, 'Delivered', deliveryId, delivery.volumeContainers, { date: delivery.date, liters: delivery.liters });
        const bccList = getBCCList();
        // Generate Delivery Receipt PDF
        const pdfBuffer = await generateDeliveryReceiptPDF(userData, delivery);
        await (0, email_1.sendEmail)({
            to: targetEmails.join(','),
            bcc: bccList,
            subject: template.subject,
            text: `Your delivery is complete. The receipt is attached. View deliveries: ${(0, app_links_1.appUrl)(app_links_1.APP_PATHS.deliveries)}`,
            html: template.html,
            attachments: [{
                    filename: `Receipt_${deliveryId}.pdf`,
                    content: pdfBuffer
                }]
        });
    }
});
const ondeliveryupdate = (0, firestore_2.onDocumentUpdated)((0, function_runtime_1.withDatabase)({
    document: "users/{userId}/deliveries/{deliveryId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    if (!event.data)
        return;
    const before = event.data.before.data();
    const after = event.data.after.data();
    const userId = event.params.userId;
    const deliveryId = event.params.deliveryId;
    if (before.status === after.status)
        return;
    const db = (0, function_runtime_1.getDb)();
    const userDoc = await db.collection("users").doc(userId).get();
    const userData = userDoc.data();
    await createNotification(userId, { type: 'delivery', title: `Delivery ${after.status}`, description: `Your delivery is now ${after.status}.`, data: { deliveryId } });
    const targetEmails = getRecipients(userData);
    if (targetEmails.length > 0 && after.status === 'Delivered') {
        const template = (0, email_1.getDeliveryStatusTemplate)(userData.businessName, 'Delivered', deliveryId, after.volumeContainers, { date: after.date, liters: after.liters });
        const bccList = getBCCList();
        // Generate Delivery Receipt PDF
        const pdfBuffer = await generateDeliveryReceiptPDF(userData, after);
        await (0, email_1.sendEmail)({
            to: targetEmails.join(','),
            bcc: bccList,
            subject: template.subject,
            text: `Your delivery is complete. The receipt is attached. View deliveries: ${(0, app_links_1.appUrl)(app_links_1.APP_PATHS.deliveries)}`,
            html: template.html,
            attachments: [{
                    filename: `Receipt_${deliveryId}.pdf`,
                    content: pdfBuffer
                }]
        });
    }
});
const onleavestatusupdate = (0, firestore_2.onDocumentUpdated)((0, function_runtime_1.withDatabase)({
    document: "hr_companies/{companyId}/leaveRequests/{requestId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    if (!event.data)
        return;
    const before = event.data.before.data();
    const after = event.data.after.data();
    if (before.status === after.status || after.status === 'pending')
        return;
    logger.info(`Leave Request ${event.params.requestId} resolved to ${after.status}. Notifying employee.`);
    const period = `${after.startDate || ''} - ${after.endDate || ''}`;
    const template = (0, email_1.getLeaveStatusTemplate)(after.employeeName || '', after.type || '', period, after.status || '');
    const db = (0, function_runtime_1.getDb)();
    const employeeDoc = await db.collection('users').doc(after.employeeId || '').get();
    const employeeData = employeeDoc.data();
    if (employeeData === null || employeeData === void 0 ? void 0 : employeeData.email) {
        try {
            await (0, email_1.sendEmail)({
                to: employeeData.email,
                subject: template.subject,
                text: `Your leave request for ${period} has been ${after.status}.`,
                html: template.html
            });
            logger.info(`Leave notification dispatched to ${employeeData.email}`);
        }
        catch (error) {
            logger.error(`Failed to send leave status email`, error);
        }
    }
});
const onpaymentupdate = (0, firestore_2.onDocumentUpdated)((0, function_runtime_1.withDatabase)({
    document: "users/{userId}/payments/{paymentId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    if (!event.data)
        return;
    const before = event.data.before.data();
    const after = event.data.after.data();
    const userId = event.params.userId;
    if (before.status !== 'Paid' && after.status === 'Paid') {
        await createNotification(userId, { type: 'payment', title: 'Payment Confirmed', description: `Payment for invoice ${after.id} confirmed.`, data: { paymentId: after.id } });
    }
});
const ontopuprequestupdate = (0, firestore_2.onDocumentUpdated)((0, function_runtime_1.withDatabase)({
    document: "users/{userId}/topUpRequests/{requestId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    if (!event.data)
        return;
    const before = event.data.before.data();
    const after = event.data.after.data();
    const userId = event.params.userId;
    if (before.status === after.status || after.status !== 'Approved')
        return;
    const db = (0, function_runtime_1.getDb)();
    const userDoc = await db.collection('users').doc(userId).get();
    const userData = userDoc.data();
    const targetEmails = getRecipients(userData);
    if (targetEmails.length > 0) {
        const template = (0, email_1.getTopUpConfirmationTemplate)(userData.businessName, after.amount);
        // Financial CC restriction applied here
        const ccList = getFinancialCCList(userData.clientId);
        const bccList = getBCCList();
        await (0, email_1.sendEmail)({
            to: targetEmails.join(','),
            cc: ccList,
            bcc: bccList,
            subject: template.subject,
            text: `Your top-up of ${(0, email_1.formatPeso)(after.amount)} was approved. View billing: ${(0, app_links_1.appUrl)(app_links_1.APP_PATHS.billing)}`,
            html: template.html
        });
    }
});
const onrefillrequestcreate = (0, firestore_2.onDocumentCreated)((0, function_runtime_1.withDatabase)({
    document: "users/{userId}/refillRequests/{requestId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    if (!event.data)
        return;
    const userId = event.params.userId;
    const requestId = event.params.requestId;
    const request = event.data.data();
    const db = (0, function_runtime_1.getDb)();
    const userDoc = await db.collection('users').doc(userId).get();
    const userData = userDoc.data();
    await createNotification(userId, {
        type: 'delivery',
        title: 'Refill Priority Confirmed',
        description: `We have received your ${request.requestedDate ? 'scheduled' : 'ASAP'} refill request.`,
        data: { requestId }
    });
    const targetEmails = getRecipients(userData);
    if (targetEmails.length > 0) {
        const template = (0, email_1.getRefillRequestTemplate)(userData.businessName, 'Requested', requestId, request.requestedDate);
        const bccList = getBCCList();
        await (0, email_1.sendEmail)({
            to: targetEmails.join(','),
            bcc: bccList,
            subject: template.subject,
            text: `Refill request received. Track it: ${(0, app_links_1.appUrl)(app_links_1.APP_PATHS.home)}`,
            html: template.html
        });
    }
});
const onrefillrequestupdate = (0, firestore_2.onDocumentUpdated)((0, function_runtime_1.withDatabase)({
    document: "users/{userId}/refillRequests/{requestId}",
    secrets: ["BREVO_API_KEY"]
}), async (event) => {
    if (!event.data)
        return;
    const before = event.data.before.data();
    const after = event.data.after.data();
    const userId = event.params.userId;
    const requestId = event.params.requestId;
    if (before.status === after.status)
        return;
    const db = (0, function_runtime_1.getDb)();
    const userDoc = await db.collection('users').doc(userId).get();
    const userData = userDoc.data();
    await createNotification(userId, {
        type: 'delivery',
        title: `Refill ${after.status}`,
        description: `Your refill request is now ${after.status}.`,
        data: { requestId }
    });
    const targetEmails = getRecipients(userData);
    if (targetEmails.length > 0) {
        const template = (0, email_1.getRefillRequestTemplate)(userData.businessName, after.status, requestId, after.requestedDate);
        const bccList = getBCCList();
        await (0, email_1.sendEmail)({
            to: targetEmails.join(','),
            bcc: bccList,
            subject: template.subject,
            text: `Your refill request is now ${after.status}. Track it: ${(0, app_links_1.appUrl)(app_links_1.APP_PATHS.home)}`,
            html: template.html
        });
    }
});
const onfileupload = (0, storage_2.onObjectFinalized)({ memory: "256MiB" }, async (event) => {
    var _a;
    const filePath = event.data.name;
    if (!filePath || ((_a = event.data.contentType) === null || _a === void 0 ? void 0 : _a.startsWith('application/x-directory')))
        return;
    const storage = (0, storage_1.getStorage)();
    const db = (0, function_runtime_1.getDb)();
    const bucket = storage.bucket(event.data.bucket);
    const file = bucket.file(filePath);
    const [url] = await file.getSignedUrl({ action: "read", expires: "01-01-2500" });
    if (filePath.startsWith("users/") && filePath.includes("/profile/")) {
        const userId = filePath.split("/")[1];
        await db.collection("users").doc(userId).update({ photoURL: url });
    }
    else if (filePath.startsWith("users/") && filePath.includes("/support_profile/")) {
        const userId = filePath.split("/")[1];
        await db.collection("users").doc(userId).update({ supportPhotoURL: url });
    }
    else if (filePath.startsWith("users/") && filePath.includes("/payments/")) {
        const customMetadata = event.data.metadata;
        if ((customMetadata === null || customMetadata === void 0 ? void 0 : customMetadata.paymentId) && (customMetadata === null || customMetadata === void 0 ? void 0 : customMetadata.userId)) {
            await db.collection("users").doc(customMetadata.userId).collection("payments").doc(customMetadata.paymentId).update({ proofOfPaymentUrl: url, status: "Pending Review" });
        }
    }
});
const cloudFunctions = {
    generateMonthlyInvoices: billing_1.generateMonthlyInvoices,
    syncDeliveryBilling: billing_1.syncDeliveryBilling,
    createWorkspaceFileUpload: workspace_files_1.createWorkspaceFileUpload,
    finalizeWorkspaceFileUpload: workspace_files_1.finalizeWorkspaceFileUpload,
    notifyStationsOfUpcomingRefills,
    onuserupdate,
    onpaymentremindercreate,
    onmanualreceiptcreate,
    onpaysliprequestcreate,
    onunclaimedprofilecreate,
    onunclaimedemployeecreate,
    ondeliverycreate,
    ondeliveryupdate,
    onleavestatusupdate,
    onpaymentupdate,
    ontopuprequestupdate,
    onrefillrequestcreate,
    onrefillrequestupdate,
    onstatementresendcreate,
};
// Storage is shared. Only the live function should listen, otherwise a dev copy
// would also run on every upload and write a second set of user documents.
if (!(0, function_runtime_1.isDevFunctionsCodebase)()) {
    cloudFunctions.onfileupload = onfileupload;
}
(0, function_runtime_1.assignFunctionExports)(module.exports, cloudFunctions);
//# sourceMappingURL=index.js.map