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
Object.defineProperty(exports, "__esModule", { value: true });
exports.escapeHtml = escapeHtml;
exports.formatPeso = formatPeso;
exports.formatManilaDay = formatManilaDay;
exports.sendEmail = sendEmail;
exports.getWelcomeUnclaimedTemplate = getWelcomeUnclaimedTemplate;
exports.getDeliveryStatusTemplate = getDeliveryStatusTemplate;
exports.getPaymentStatusTemplate = getPaymentStatusTemplate;
exports.getTopUpConfirmationTemplate = getTopUpConfirmationTemplate;
exports.getNewInvoiceTemplate = getNewInvoiceTemplate;
exports.getUpdatedStatementTemplate = getUpdatedStatementTemplate;
exports.getPaymentReminderTemplate = getPaymentReminderTemplate;
exports.getRefillRequestTemplate = getRefillRequestTemplate;
exports.getSanitationScheduledTemplate = getSanitationScheduledTemplate;
exports.getSanitationReportTemplate = getSanitationReportTemplate;
exports.getStationRefillNoticeTemplate = getStationRefillNoticeTemplate;
exports.getEmployeeInvitationTemplate = getEmployeeInvitationTemplate;
exports.getEmployeePayslipTemplate = getEmployeePayslipTemplate;
exports.getLeaveStatusTemplate = getLeaveStatusTemplate;
const nodemailer = __importStar(require("nodemailer"));
const logger = __importStar(require("firebase-functions/logger"));
const app_links_1 = require("./app-links");
// Design tokens shared with the customer app (src/components/river/ui.tsx).
const INK = '#0A0A0A';
const BODY = '#52525B';
const MUTED = '#8A8A94';
const LINE = '#ECECEF';
const CANVAS = '#F5F5F7';
const SOFT = '#F5F7FA';
const PRIMARY = '#1A2C49';
const FONT = `'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;
const LITER_RATIO = 19.5;
const SUPPORT_EMAIL = 'customers@riverph.com';
/** Wordmark rendered to PNG (Gmail and Outlook block SVG). 363x96, shown at 106x28. */
const LOGO_URL = (0, app_links_1.brandAssetUrl)('river-wordmark-email.png');
const GCASH_QR = 'https://firebasestorage.googleapis.com/v0/b/smartrefill-singapore/o/River%20Mobile%2FPayments%2FRiver_gcash.png?alt=media&token=13c80b31-8f08-4857-a066-5a666d546d81';
const BPI_QR = 'https://firebasestorage.googleapis.com/v0/b/smartrefill-singapore/o/River%20Mobile%2FPayments%2Friver_BPI.png?alt=media&token=6ac4fd16-2014-40fe-b7cf-1fdf3e94a61e';
const MAYA_QR = 'https://firebasestorage.googleapis.com/v0/b/smartrefill-singapore/o/River%20Mobile%2FPayments%2Friver_maya.png?alt=media&token=a3ca4e56-c797-4d9a-8dcd-4b78a0a96965';
const PAYMENT_CHANNELS = [
    { name: 'GCash', holder: 'Jamie Camille L.', account: '09557750188', qr: GCASH_QR },
    { name: 'BPI', holder: 'Jimboy R.', account: '3489145013', qr: BPI_QR },
    { name: 'Maya', holder: 'Jimboy R.', account: '09557750188', qr: MAYA_QR },
];
// ---------- formatting helpers ----------
function escapeHtml(value) {
    return String(value !== null && value !== void 0 ? value : '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
/** ₱12,345.50 — always the peso sign, thousands separators and two decimals. */
function formatPeso(amount) {
    const n = typeof amount === 'string' ? Number(amount.replace(/[^0-9.-]/g, '')) : Number(amount !== null && amount !== void 0 ? amount : 0);
    const safe = Number.isFinite(n) ? n : 0;
    const sign = safe < 0 ? '-' : '';
    return `${sign}₱${Math.abs(safe).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function formatNumber(n, digits = 0) {
    return Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: digits });
}
function plural(n, one, many = `${one}s`) {
    return `${formatNumber(n)} ${n === 1 ? one : many}`;
}
/** Formats a Firestore Timestamp, Date or ISO / YYYY-MM-DD string as "Mon, Nov 28, 2026" in Manila. */
function formatManilaDay(value) {
    if (!value)
        return '';
    let date = null;
    if (value instanceof Date)
        date = value;
    else if (typeof (value === null || value === void 0 ? void 0 : value.toDate) === 'function')
        date = value.toDate();
    else if (typeof value === 'string') {
        date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00+08:00`) : new Date(value);
    }
    if (!date || Number.isNaN(date.getTime()))
        return typeof value === 'string' ? value : '';
    return date.toLocaleDateString('en-US', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}
function deliverySummaryText(summary) {
    var _a;
    if (!summary || !summary.deliveries)
        return '';
    const parts = [plural(summary.deliveries, 'delivery', 'deliveries')];
    if (summary.containers) {
        const liters = (_a = summary.liters) !== null && _a !== void 0 ? _a : summary.containers * LITER_RATIO;
        parts.push(`${plural(summary.containers, 'container')} (${formatNumber(liters, 1)} L)`);
    }
    return parts.join(' · ');
}
const TONES = {
    blue: { bg: '#EAF1FB', fg: '#1E4E8C' },
    green: { bg: '#E8F6EE', fg: '#15803D' },
    amber: { bg: '#FEF4E2', fg: '#9A5B00' },
    red: { bg: '#FDECEC', fg: '#B91C1C' },
    gray: { bg: '#F0F0F2', fg: '#52525B' },
};
function pill(label, tone = 'blue') {
    const t = TONES[tone];
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px 0;"><tr><td style="background:${t.bg};border-radius:999px;padding:5px 12px;font-family:${FONT};font-size:12px;line-height:16px;font-weight:700;color:${t.fg};">${escapeHtml(label)}</td></tr></table>`;
}
function hero(label, value, note) {
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 8px 0;"><tr><td style="background:${SOFT};border-radius:16px;padding:20px;font-family:${FONT};">
    <div style="font-size:13px;line-height:18px;font-weight:600;color:${MUTED};">${escapeHtml(label)}</div>
    <div class="rb-hero" style="font-size:34px;line-height:42px;font-weight:800;color:${INK};letter-spacing:-0.02em;margin-top:4px;">${escapeHtml(value)}</div>
    ${note ? `<div style="font-size:13px;line-height:18px;color:${BODY};margin-top:4px;">${escapeHtml(note)}</div>` : ''}
  </td></tr></table>`;
}
function facts(rows) {
    const visible = rows.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '');
    if (!visible.length)
        return '';
    const cells = visible.map(([label, value], i) => `<tr>
      <td valign="top" style="padding:12px 12px 12px 0;${i ? `border-top:1px solid ${LINE};` : ''}font-family:${FONT};font-size:14px;line-height:20px;color:${MUTED};white-space:nowrap;">${escapeHtml(label)}</td>
      <td valign="top" align="right" style="padding:12px 0;${i ? `border-top:1px solid ${LINE};` : ''}font-family:${FONT};font-size:14px;line-height:20px;font-weight:600;color:${INK};">${escapeHtml(value)}</td>
    </tr>`).join('');
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px;">${cells}</table>`;
}
function paragraph(html) {
    return `<p style="margin:0 0 12px 0;font-family:${FONT};font-size:15px;line-height:24px;color:${BODY};">${html}</p>`;
}
function steps(labels, current) {
    const cells = labels.map((label, i) => {
        const on = i <= current;
        return `<td width="${Math.floor(100 / labels.length)}%" align="center" valign="top" style="padding:0 4px;font-family:${FONT};">
      <div style="height:6px;border-radius:3px;background:${on ? PRIMARY : '#DADDE3'};font-size:0;line-height:0;">&nbsp;</div>
      <div style="margin-top:8px;font-size:12px;line-height:16px;font-weight:700;color:${on ? INK : MUTED};">${escapeHtml(label)}</div>
    </td>`;
    }).join('');
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 4px 0;"><tr>${cells}</tr></table>`;
}
function button(label, url) {
    // Bulletproof button: 15px + 20px + 15px = 50px tall, full width.
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:28px;"><tr>
    <td align="center" bgcolor="${PRIMARY}" style="border-radius:14px;background:${PRIMARY};">
      <a href="${escapeHtml(url)}" target="_blank" style="display:block;padding:15px 24px;font-family:${FONT};font-size:16px;line-height:20px;font-weight:700;color:#FFFFFF;text-decoration:none;text-align:center;border-radius:14px;">${escapeHtml(label)}</a>
    </td></tr></table>`;
}
function paymentOptions() {
    const cols = PAYMENT_CHANNELS.map((c, i) => `${i ? `<td width="8" style="font-size:0;line-height:0;">&nbsp;</td>` : ''}
      <td width="33%" align="center" valign="top" style="background:${SOFT};border-radius:14px;padding:12px 6px;font-family:${FONT};">
        <img src="${c.qr}" width="72" height="72" alt="${escapeHtml(c.name)} QR" style="display:block;margin:0 auto 8px auto;width:72px;height:72px;border:0;border-radius:6px;">
        <div style="font-size:13px;line-height:18px;font-weight:700;color:${INK};">${escapeHtml(c.name)}</div>
        <div style="font-size:11px;line-height:16px;color:${MUTED};">${escapeHtml(c.holder)}<br>${escapeHtml(c.account)}</div>
      </td>`).join('');
    return `<div style="margin-top:28px;font-family:${FONT};font-size:13px;line-height:18px;font-weight:700;color:${INK};">Ways to pay</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px;table-layout:fixed;"><tr>${cols}</tr></table>`;
}
/**
 * Shared shell for every River email: wordmark, one white card, one button, short footer.
 * Email-safe: tables and inline styles, 560px max, fluid down to 320px.
 */
function renderEmail({ title, preheader, body, cta }) {
    const home = (0, app_links_1.appUrl)(app_links_1.APP_PATHS.home);
    const site = (0, app_links_1.appUrl)('/').replace(/\/$/, '');
    return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
  body { margin:0; padding:0; -webkit-text-size-adjust:100%; }
  @media (max-width: 480px) {
    .rb-outer { padding: 16px 12px !important; }
    .rb-pad { padding: 28px 20px 24px 20px !important; }
    .rb-hero { font-size: 30px !important; line-height: 38px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${CANVAS};">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${CANVAS};">${escapeHtml(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${CANVAS};">
  <tr><td align="center" class="rb-outer" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;width:100%;">
      <tr><td style="padding:0 4px 18px 4px;">
        <a href="${home}" target="_blank" style="text-decoration:none;"><img src="${LOGO_URL}" width="106" height="28" alt="River" style="display:block;width:106px;height:28px;border:0;outline:none;font-family:${FONT};font-size:20px;font-weight:800;color:${PRIMARY};"></a>
      </td></tr>
      <tr><td style="background:#FFFFFF;border:1px solid ${LINE};border-radius:24px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td class="rb-pad" style="padding:32px 32px 28px 32px;font-family:${FONT};">
            <h1 style="margin:0 0 10px 0;font-family:${FONT};font-size:24px;line-height:32px;font-weight:700;letter-spacing:-0.02em;color:${INK};">${escapeHtml(title)}</h1>
            ${body}
            ${cta ? button(cta.label, cta.url) : ''}
          </td>
        </tr></table>
      </td></tr>
      <tr><td align="center" style="padding:20px 12px 4px 12px;font-family:${FONT};font-size:12px;line-height:18px;color:${MUTED};">
        Questions? Reply to this email or write <a href="mailto:${SUPPORT_EMAIL}" style="color:${MUTED};text-decoration:underline;">${SUPPORT_EMAIL}</a>.<br>
        River Philippines · <a href="${site}" target="_blank" style="color:${MUTED};text-decoration:underline;">${site.replace(/^https:\/\//, '')}</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}
/**
 * Sends an email using the Brevo SMTP relay.
 */
async function sendEmail({ to, cc, bcc, subject, text, html, attachments }) {
    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) {
        logger.error('CRITICAL: BREVO_API_KEY is not set or not mounted. Email sending aborted.');
        throw new Error('Missing SMTP credentials.');
    }
    try {
        const transporter = nodemailer.createTransport({
            host: 'smtp-relay.brevo.com',
            port: 587,
            auth: {
                user: '998b0f001@smtp-brevo.com',
                pass: apiKey,
            },
        });
        const info = await transporter.sendMail({
            from: '"River Philippines" <customers@riverph.com>',
            to,
            cc,
            bcc,
            subject,
            text,
            html,
            attachments,
        });
        logger.info(`Email sent successfully. MessageID: ${info.messageId}`);
        return info;
    }
    catch (error) {
        logger.error('Nodemailer Error: Failed to dispatch email.', error);
        throw error;
    }
}
// ---------- customer emails ----------
/** Welcome email for an account an admin created (unclaimed profile). */
function getWelcomeUnclaimedTemplate(businessName, clientId, planName, address, schedule) {
    const plan = planName.replace(/^\s*-\s*|\s*-\s*$/g, '').trim();
    return {
        subject: `Welcome to River, ${businessName}`,
        html: renderEmail({
            title: 'Welcome to River',
            preheader: `Your account is ready. Your Client ID is ${clientId}.`,
            body: paragraph(`Hi ${escapeHtml(businessName)}, your account is ready. Activate it with your Client ID to see deliveries, billing and water quality in one place.`)
                + facts([
                    ['Client ID', clientId],
                    ['Plan', plan],
                    ['Delivery', schedule && !/^TBD \/ TBD$/.test(schedule) ? schedule : ''],
                    ['Address', address && address !== 'N/A' ? address : ''],
                ]),
            cta: { label: 'Activate account', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.claimAccount) },
        }),
    };
}
function getDeliveryStatusTemplate(businessName, status, trackingId, volume, details = {}) {
    const containers = Number(volume || 0);
    const liters = details.liters || containers * LITER_RATIO;
    const day = formatManilaDay(details.date);
    return {
        subject: `Delivered: ${plural(containers, 'container')}${day ? ` on ${day}` : ''}`,
        html: renderEmail({
            title: 'Your water was delivered',
            preheader: `${plural(containers, 'container')} delivered to ${businessName}. Receipt attached.`,
            body: pill(status || 'Delivered', 'green')
                + paragraph(`Hi ${escapeHtml(businessName)}, your delivery is complete. The receipt is attached.`)
                + facts([
                    ['Date', day],
                    ['Containers', formatNumber(containers)],
                    ['Volume', `${formatNumber(liters, 1)} L`],
                    ['Reference', trackingId],
                ]),
            cta: { label: 'View deliveries', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.deliveries) },
        }),
    };
}
function getPaymentStatusTemplate(businessName, invoiceId, amount, status) {
    const isPaid = status === 'Paid';
    return {
        subject: isPaid ? `Receipt: ${formatPeso(amount)} received` : `We're reviewing your payment of ${formatPeso(amount)}`,
        html: renderEmail({
            title: isPaid ? 'Payment received' : 'Payment under review',
            preheader: isPaid ? `Thank you. Your receipt for ${invoiceId} is attached.` : `We'll confirm your payment for ${invoiceId} once it's verified.`,
            body: pill(isPaid ? 'Paid' : 'In review', isPaid ? 'green' : 'amber')
                + paragraph(isPaid
                    ? `Thank you, ${escapeHtml(businessName)}. Your receipt is attached.`
                    : `Hi ${escapeHtml(businessName)}, we got your proof of payment and will confirm once it's verified.`)
                + hero(isPaid ? 'Amount paid' : 'Amount', formatPeso(amount))
                + facts([['Reference', invoiceId]]),
            cta: { label: 'View billing', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.billing) },
        }),
    };
}
function getTopUpConfirmationTemplate(businessName, amount) {
    return {
        subject: `Top-up confirmed: ${formatPeso(amount)}`,
        html: renderEmail({
            title: 'Top-up confirmed',
            preheader: `${formatPeso(amount)} was added to your River balance.`,
            body: paragraph(`Hi ${escapeHtml(businessName)}, your top-up was approved and added to your balance.`)
                + hero('Added to balance', `+${formatPeso(amount)}`),
            cta: { label: 'View billing', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.billing) },
        }),
    };
}
/** Monthly statement of account (SOA). The PDF is attached by the caller. */
function getNewInvoiceTemplate(businessName, invoiceId, amount, period, summary) {
    return {
        subject: `Your ${period} statement: ${formatPeso(amount)}`,
        html: renderEmail({
            title: `Your ${period} statement`,
            preheader: `Amount due ${formatPeso(amount)}. Your statement of account is attached.`,
            body: paragraph(`Hi ${escapeHtml(businessName)}, your statement of account is ready. The PDF is attached.`)
                + hero('Amount due', formatPeso(amount))
                + facts([
                    ['Period', period],
                    ['Deliveries', deliverySummaryText(summary)],
                    ['Reference', invoiceId],
                ])
                + paymentOptions(),
            cta: { label: 'View billing', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.billing) },
        }),
    };
}
/**
 * Corrected statement for a period that was already emailed. Same layout as
 * the monthly statement, plus the breakdown so the new total is explained.
 */
function getUpdatedStatementTemplate(businessName, invoiceId, amount, period, summary, breakdown = []) {
    const lines = breakdown
        .filter((line) => Math.abs(Number(line.amount) || 0) >= 0.005)
        .map((line) => [line.label, formatPeso(line.amount)]);
    return {
        subject: `Updated statement of account — ${period}`,
        html: renderEmail({
            title: `Updated ${period} statement`,
            preheader: `Amount due ${formatPeso(amount)}. This replaces the ${period} statement we sent earlier.`,
            body: paragraph(`Hi ${escapeHtml(businessName)}, this replaces the ${escapeHtml(period)} statement we sent earlier. It now includes every delivery for the month. The updated PDF is attached.`)
                + hero('Amount due', formatPeso(amount))
                + facts([
                    ['Period', period],
                    ['Deliveries', deliverySummaryText(summary)],
                    ...lines,
                    ['Reference', invoiceId],
                ])
                + paymentOptions(),
            cta: { label: 'View billing', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.billing) },
        }),
    };
}
/** Follow-up for an open statement. Sent with a freshly generated SOA PDF. */
function getPaymentReminderTemplate(businessName, amount, period, summary) {
    return {
        subject: `Reminder: ${period} statement, ${formatPeso(amount)}`,
        html: renderEmail({
            title: `Reminder: ${period} statement`,
            preheader: `Amount due ${formatPeso(amount)}. Your latest statement is attached.`,
            body: paragraph(`Hi ${escapeHtml(businessName)}, a friendly reminder about your ${escapeHtml(period)} statement. The latest copy is attached.`)
                + hero('Amount due', formatPeso(amount))
                + facts([
                    ['Period', period],
                    ['Deliveries', deliverySummaryText(summary)],
                ])
                + paymentOptions(),
            cta: { label: 'View billing', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.billing) },
        }),
    };
}
const REFILL_STEPS = ['Requested', 'Preparing', 'On the way', 'Delivered'];
const REFILL_STATUS = {
    'Requested': { label: 'Requested', step: 0, tone: 'blue', title: 'Refill request received', line: "We've notified your station. We'll email you as it moves." },
    'In Production': { label: 'Preparing', step: 1, tone: 'blue', title: 'Your refill is being prepared', line: 'Your station is preparing your water now.' },
    'Out for Delivery': { label: 'On the way', step: 2, tone: 'blue', title: 'Your refill is on the way', line: 'Your water is out for delivery.' },
    'Completed': { label: 'Delivered', step: 3, tone: 'green', title: 'Refill delivered', line: 'Your refill request is complete.' },
    'Cancelled': { label: 'Cancelled', step: -1, tone: 'red', title: 'Refill request cancelled', line: 'This refill request was cancelled. Reply to this email if that looks wrong.' },
};
function getRefillRequestTemplate(businessName, status, requestId, date) {
    const s = REFILL_STATUS[status] || { label: status, step: 0, tone: 'blue', title: `Refill request: ${status}`, line: `Your refill request is now ${status}.` };
    const when = date ? formatManilaDay(date) : 'As soon as possible';
    return {
        subject: status === 'Requested' ? 'Refill request received' : `Refill update: ${s.label}`,
        html: renderEmail({
            title: s.title,
            preheader: `${s.label} · ${when}`,
            body: pill(s.label, s.tone)
                + paragraph(`Hi ${escapeHtml(businessName)}, ${escapeHtml(s.line.charAt(0).toLowerCase() + s.line.slice(1))}`)
                + (s.step >= 0 ? steps(REFILL_STEPS, s.step) : '')
                + facts([
                    ['Delivery', when],
                    ['Reference', requestId],
                ]),
            cta: { label: 'Track refill', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.home) },
        }),
    };
}
function getSanitationScheduledTemplate(businessName, assignedTo, date) {
    return {
        subject: `Sanitation visit scheduled: ${formatManilaDay(date) || date}`,
        html: renderEmail({
            title: 'Sanitation visit scheduled',
            preheader: `${formatManilaDay(date) || date} with ${assignedTo}.`,
            body: paragraph(`Hi ${escapeHtml(businessName)}, we've scheduled a sanitation visit for your dispensers.`)
                + facts([['Date', formatManilaDay(date) || date], ['Officer', assignedTo]]),
            cta: { label: 'Open River', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.home) },
        }),
    };
}
function getSanitationReportTemplate(businessName, assignedTo, date, score) {
    return {
        subject: `Sanitation report ready: ${score}`,
        html: renderEmail({
            title: 'Sanitation report ready',
            preheader: `Score ${score} from your ${formatManilaDay(date) || date} visit.`,
            body: paragraph(`Hi ${escapeHtml(businessName)}, the report from your latest sanitation visit is ready.`)
                + hero('Score', score)
                + facts([['Visit', formatManilaDay(date) || date], ['Officer', assignedTo]]),
            cta: { label: 'View report', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.home) },
        }),
    };
}
// ---------- station emails ----------
/** Daily notice to a water station about tomorrow's scheduled refill. No app button: stations act on the details. */
function getStationRefillNoticeTemplate(stationName, businessName, address, day, time) {
    return {
        subject: `Delivery tomorrow: ${businessName}`,
        html: renderEmail({
            title: 'Delivery tomorrow',
            preheader: `${businessName} · ${day} ${time}`,
            body: paragraph(`Hi ${escapeHtml(stationName)}, please prepare containers for this scheduled delivery.`)
                + facts([
                    ['Client', businessName],
                    ['Day', `Tomorrow, ${day}`],
                    ['Time', time],
                    ['Address', address && address !== 'N/A' ? address : ''],
                ]),
        }),
    };
}
// ---------- team (HR) emails ----------
function getEmployeeInvitationTemplate(employeeName, businessName, signupUrl) {
    return {
        subject: `Join ${businessName} on River`,
        html: renderEmail({
            title: `Join ${businessName} on River`,
            preheader: `${businessName} invited you to their River workspace.`,
            body: paragraph(`Hi ${escapeHtml(employeeName)}, ${escapeHtml(businessName)} invited you to their team on River. Create your account to get started.`),
            cta: { label: 'Accept invite', url: signupUrl },
        }),
    };
}
function getEmployeePayslipTemplate(employeeName, businessName, period, amount) {
    return {
        subject: `Your payslip for ${period}`,
        html: renderEmail({
            title: 'Your payslip is ready',
            preheader: `Net pay ${formatPeso(amount)} for ${period}. PDF attached.`,
            body: paragraph(`Hi ${escapeHtml(employeeName)}, your payslip from ${escapeHtml(businessName)} is attached.`)
                + hero('Net pay', formatPeso(amount))
                + facts([['Period', period], ['Employer', businessName]]),
            cta: { label: 'Open River', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.hrHome) },
        }),
    };
}
function getLeaveStatusTemplate(employeeName, type, period, status) {
    const isApproved = status === 'approved';
    const label = status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Updated';
    return {
        subject: `Leave ${status || 'updated'}: ${period}`,
        html: renderEmail({
            title: `Leave ${status || 'updated'}`,
            preheader: `${type} · ${period}`,
            body: pill(label, isApproved ? 'green' : status === 'rejected' || status === 'declined' ? 'red' : 'gray')
                + paragraph(`Hi ${escapeHtml(employeeName)}, your leave request was ${escapeHtml(status || 'updated')}.`)
                + facts([['Type', type], ['Dates', period]]),
            cta: { label: 'View leave', url: (0, app_links_1.appUrl)(app_links_1.APP_PATHS.hrLeave) },
        }),
    };
}
//# sourceMappingURL=email.js.map