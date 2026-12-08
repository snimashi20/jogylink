import { Logger } from '@nestjs/common';
import { z } from 'zod';

/**
 * M8 — SMS settings, read from the environment (see .env.example, "SMS gateway (M8)").
 * Kept apart from the app-wide env schema so SMS can never stop the API from starting: a missing
 * or invalid value falls back to its default with a warning in the log, and with no SMS_API_KEY
 * messages are only written to the log (development and tests).
 */
export const SMS_DEFAULTS = {
  /** At most 11 characters: the GSM limit for a sender name. Must be the one Text.lk approved. */
  SMS_SENDER_ID: 'JogyProduct',
  /** The public website's address, used to build the tracking link in the SMS. */
  WEB_PUBLIC_URL: 'http://localhost:3027',
} as const;

const SmsConfigSchema = z.object({
  SMS_API_KEY: z.string().trim().optional(),
  SMS_SENDER_ID: z.string().trim().min(1).max(11),
  WEB_PUBLIC_URL: z.string().trim().url(),
});

export type SmsConfig = z.infer<typeof SmsConfigSchema>;
export const SMS_CONFIG = 'SMS_CONFIG';

export function loadSmsConfig(
  source: Record<string, string | undefined>,
  warn: (message: string) => void = (m) => new Logger('SmsConfig').warn(m),
): SmsConfig {
  // The defaults go through the schema too, so a default that breaks it fails the tests.
  const input = {
    SMS_API_KEY: source.SMS_API_KEY || undefined,
    SMS_SENDER_ID: source.SMS_SENDER_ID || SMS_DEFAULTS.SMS_SENDER_ID,
    WEB_PUBLIC_URL: source.WEB_PUBLIC_URL || SMS_DEFAULTS.WEB_PUBLIC_URL,
  };
  const parsed = SmsConfigSchema.safeParse(input);
  if (parsed.success) return parsed.data;

  for (const issue of parsed.error.issues) {
    const key = issue.path[0] as keyof typeof SMS_DEFAULTS;
    warn(`${key} is not valid (${issue.message}): using ${SMS_DEFAULTS[key]} instead`);
    input[key] = SMS_DEFAULTS[key];
  }
  return SmsConfigSchema.parse(input);
}
