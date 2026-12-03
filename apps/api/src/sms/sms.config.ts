import { z } from 'zod';

/**
 * M8 — SMS settings, read from the environment (see .env.example, "SMS gateway (M8)").
 * Kept apart from the app-wide env schema so SMS can never stop the API from starting:
 * with no SMS_API_KEY, messages are only written to the log (development and tests).
 */
const SmsConfigSchema = z.object({
  SMS_API_KEY: z.string().trim().optional(),
  SMS_SENDER_ID: z.string().trim().min(1).max(11).default('JogyProducts'),
  /** The public website's address, used to build the tracking link in the SMS. */
  WEB_PUBLIC_URL: z.string().trim().url().default('http://localhost:3000'),
});

export type SmsConfig = z.infer<typeof SmsConfigSchema>;
export const SMS_CONFIG = 'SMS_CONFIG';

export function loadSmsConfig(source: Record<string, string | undefined>): SmsConfig {
  const parsed = SmsConfigSchema.safeParse({
    SMS_API_KEY: source.SMS_API_KEY || undefined,
    SMS_SENDER_ID: source.SMS_SENDER_ID || undefined,
    WEB_PUBLIC_URL: source.WEB_PUBLIC_URL || undefined,
  });
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid SMS configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
