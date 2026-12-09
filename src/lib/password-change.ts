import {
  EmailAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  updatePassword,
  type Auth,
  type User,
} from 'firebase/auth';

export const MIN_PASSWORD_LENGTH = 6;

export type PasswordAccountKind = 'password' | 'other-with-email' | 'no-email';

/**
 * password: the account signs in with email + password, so ask for the current password.
 * other-with-email: signed in another way (e.g. phone) but has an email, so a password can be added.
 * no-email: signed in with phone only and has no email, so email/password sign-in can't be set up here.
 */
export function passwordAccountKind(user: Pick<User, 'email' | 'providerData'> | null | undefined): PasswordAccountKind {
  if (!user) return 'no-email';
  const providers = (user.providerData || []).map((provider) => provider.providerId);
  if (providers.includes('password')) return 'password';
  // Unknown provider list: keep the existing behaviour and ask for the current password.
  if (providers.length === 0) return user.email ? 'password' : 'no-email';
  if (user.email) return 'other-with-email';
  return 'no-email';
}

export function validateNewPassword(currentPassword: string, newPassword: string, confirmPassword: string, needsCurrent: boolean): string | null {
  if (needsCurrent && !currentPassword) return 'Enter your current password.';
  if (!newPassword) return 'Enter a new password.';
  if (newPassword.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (newPassword !== confirmPassword) return 'New passwords do not match.';
  if (needsCurrent && newPassword === currentPassword) return 'The new password must be different from the current password.';
  return null;
}

function errorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof (error as { code: unknown }).code === 'string') {
    return (error as { code: string }).code;
  }
  return '';
}

export function passwordChangeErrorMessage(error: unknown): string {
  const code = errorCode(error);
  if (code.includes('wrong-password') || code.includes('invalid-credential') || code.includes('invalid-login-credentials')) {
    return 'Your current password is incorrect.';
  }
  if (code.includes('weak-password') || code.includes('password-does-not-meet-requirements')) {
    return `That password is too weak. Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (code.includes('requires-recent-login')) {
    return 'For security, sign out and sign in again, then change your password.';
  }
  if (code.includes('too-many-requests')) return 'Too many attempts. Try again in a few minutes.';
  if (code.includes('network-request-failed')) return 'No connection. Check your internet and try again.';
  if (code.includes('provider-already-linked') || code.includes('credential-already-in-use') || code.includes('email-already-in-use')) {
    return 'This account already has a password. Use "Forgot password" on the login page to reset it.';
  }
  return 'Could not update the password. Please try again.';
}

export type PasswordChangeResult = { ok: true; added: boolean } | { ok: false; message: string };

/**
 * Change (or add) the signed-in user's password.
 * With a password provider: re-authenticate with the current password, then update.
 * Without one but with an email: link an email/password credential so they can also sign in with a password.
 */
export async function changeSignedInPassword(
  user: User,
  input: { currentPassword: string; newPassword: string; confirmPassword: string },
): Promise<PasswordChangeResult> {
  const kind = passwordAccountKind(user);
  if (kind === 'no-email') {
    return { ok: false, message: 'This account signs in with your phone number and has no email, so there is no password to change.' };
  }
  const needsCurrent = kind === 'password';
  const invalid = validateNewPassword(input.currentPassword, input.newPassword, input.confirmPassword, needsCurrent);
  if (invalid) return { ok: false, message: invalid };

  try {
    if (needsCurrent) {
      if (!user.email) return { ok: false, message: 'This account has no login email. Use "Forgot password" on the login page.' };
      const credential = EmailAuthProvider.credential(user.email, input.currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, input.newPassword);
      return { ok: true, added: false };
    }
    await linkWithCredential(user, EmailAuthProvider.credential(user.email as string, input.newPassword));
    return { ok: true, added: true };
  } catch (error) {
    return { ok: false, message: passwordChangeErrorMessage(error) };
  }
}

export async function sendResetLink(auth: Auth, email: string): Promise<PasswordChangeResult> {
  try {
    await sendPasswordResetEmail(auth, email);
    return { ok: true, added: false };
  } catch (error) {
    return { ok: false, message: passwordChangeErrorMessage(error) };
  }
}
