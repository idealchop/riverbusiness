/**
 * One place for the customer-facing app address used in emails.
 *
 * Live: https://riverbusiness.web.app (Firebase Hosting in front of App Hosting).
 * Set RB_APP_URL on a function to override it (for example a staging site).
 * The old app.riverph.com (expired certificate) and *.hosted.app links are no longer used.
 */
export const DEFAULT_APP_URL = 'https://riverbusiness.web.app';

/** Paths inside the app that emails link to. */
export const APP_PATHS = {
  home: '/dashboard',
  billing: '/dashboard/billing',
  deliveries: '/dashboard/deliveries',
  claimAccount: '/claim-account',
  signup: '/signup',
  hrHome: '/hr-dashboard',
  hrLeave: '/hr-dashboard/leave',
  hrPayroll: '/hr-dashboard/payroll',
} as const;

export function appBaseUrl(): string {
  const configured = (process.env.RB_APP_URL || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[^\s]+$/.test(configured) ? configured : DEFAULT_APP_URL;
}

export function appUrl(path: string = APP_PATHS.home): string {
  return `${appBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Hosted brand assets (served from the app's public/ folder). */
export function brandAssetUrl(file: string): string {
  return `${appBaseUrl()}/brand/${file}`;
}
