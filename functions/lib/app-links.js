"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.APP_PATHS = exports.DEFAULT_APP_URL = void 0;
exports.appBaseUrl = appBaseUrl;
exports.appUrl = appUrl;
exports.brandAssetUrl = brandAssetUrl;
/**
 * One place for the customer-facing app address used in emails.
 *
 * Live: https://riverbusiness.web.app (Firebase Hosting in front of App Hosting).
 * Set RB_APP_URL on a function to override it (for example a staging site).
 * The old app.riverph.com (expired certificate) and *.hosted.app links are no longer used.
 */
exports.DEFAULT_APP_URL = 'https://riverbusiness.web.app';
/** Paths inside the app that emails link to. */
exports.APP_PATHS = {
    home: '/dashboard',
    billing: '/dashboard/billing',
    deliveries: '/dashboard/deliveries',
    claimAccount: '/claim-account',
    signup: '/signup',
    hrHome: '/hr-dashboard',
    hrLeave: '/hr-dashboard/leave',
    hrPayroll: '/hr-dashboard/payroll',
};
function appBaseUrl() {
    const configured = (process.env.RB_APP_URL || '').trim().replace(/\/+$/, '');
    return /^https:\/\/[^\s]+$/.test(configured) ? configured : exports.DEFAULT_APP_URL;
}
function appUrl(path = exports.APP_PATHS.home) {
    return `${appBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;
}
/** Hosted brand assets (served from the app's public/ folder). */
function brandAssetUrl(file) {
    return `${appBaseUrl()}/brand/${file}`;
}
//# sourceMappingURL=app-links.js.map