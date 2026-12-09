import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordAccountKind, validateNewPassword, passwordChangeErrorMessage } from '../src/lib/password-change.ts';

const u = (email, providers) => ({ email, providerData: providers.map((providerId) => ({ providerId })) });

test('account kind', () => {
  assert.equal(passwordAccountKind(u('a@b.c', ['password'])), 'password');
  assert.equal(passwordAccountKind(u('a@b.c', ['phone', 'password'])), 'password');
  assert.equal(passwordAccountKind(u('a@b.c', ['phone'])), 'other-with-email');
  assert.equal(passwordAccountKind(u(null, ['phone'])), 'no-email');
  assert.equal(passwordAccountKind(u('a@b.c', [])), 'password');
});

test('validation', () => {
  assert.equal(validateNewPassword('', 'abcdef', 'abcdef', true), 'Enter your current password.');
  assert.equal(validateNewPassword('old123', 'abc', 'abc', true), 'Password must be at least 6 characters.');
  assert.equal(validateNewPassword('old123', 'abcdef', 'abcdeg', true), 'New passwords do not match.');
  assert.equal(validateNewPassword('abcdef', 'abcdef', 'abcdef', true), 'The new password must be different from the current password.');
  assert.equal(validateNewPassword('', 'abcdef', 'abcdef', false), null);
  assert.equal(validateNewPassword('old123', 'abcdef', 'abcdef', true), null);
});

test('error messages', () => {
  assert.match(passwordChangeErrorMessage({ code: 'auth/invalid-credential' }), /current password is incorrect/);
  assert.match(passwordChangeErrorMessage({ code: 'auth/wrong-password' }), /current password is incorrect/);
  assert.match(passwordChangeErrorMessage({ code: 'auth/weak-password' }), /too weak/);
  assert.match(passwordChangeErrorMessage({ code: 'auth/requires-recent-login' }), /sign in again/);
  assert.match(passwordChangeErrorMessage({ code: 'auth/too-many-requests' }), /Too many/);
  assert.match(passwordChangeErrorMessage({}), /try again/);
});
