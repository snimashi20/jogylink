import { PASSWORD_MAX, PASSWORD_MIN } from './user-form';

export interface PasswordChangeValues {
  current: string;
  next: string;
  confirm: string;
}
export type PasswordChangeErrors = Partial<Record<keyof PasswordChangeValues, string>>;

/** Says how to fix each box, or returns no errors. */
export function validatePasswordChange(v: PasswordChangeValues): PasswordChangeErrors {
  const errors: PasswordChangeErrors = {};
  if (v.current === '') errors.current = 'Enter your current password.';
  if (v.next.length < PASSWORD_MIN) errors.next = `Use at least ${PASSWORD_MIN} characters.`;
  else if (v.next.length > PASSWORD_MAX) errors.next = `Use at most ${PASSWORD_MAX} characters.`;
  else if (v.next === v.current) errors.next = 'Choose a password different from the current one.';
  if (v.confirm !== v.next) errors.confirm = 'The two new passwords do not match.';
  return errors;
}

export function memberSince(createdAt: Date, timeZone = 'Asia/Colombo'): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).format(createdAt);
}
