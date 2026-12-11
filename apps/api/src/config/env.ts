import { z } from 'zod';
import { PayHereModeSchema } from '@jogylink/shared';

/** Injection token for the validated environment (see ConfigModule). */
export const APP_ENV = 'APP_ENV';

/**
 * An http(s) URL. Zod's `.url()` alone is not enough: it accepts `localhost:3001`, reading
 * `localhost:` as the scheme. PayHere calls `notify_url` from its own servers, so a value that
 * is not really a web address has to fail here rather than at the first real payment.
 */
const HttpUrlSchema = z
  .string()
  .url()
  .refine((value) => /^https?:\/\//i.test(value), {
    message: 'must be an http:// or https:// URL',
  });

const BaseEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(8003),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters (see .env.example for how to make one)')
    .refine((v) => !v.toLowerCase().startsWith('change-me'), {
      message: 'JWT_SECRET is still the placeholder value',
    }),
  /** How long a login lasts. Default 12 hours = one working day on the van. */
  JWT_EXPIRES_IN_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .default(12 * 60 * 60),
  /** bcrypt cost for new passwords. Tests lower it for speed. */
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
  /** Comma-separated list of allowed web origins. */
  CORS_ORIGIN: z.string().default('http://localhost:3027'),
  /** After this many wrong passwords in a row (per IP + username) login is locked for a while. */
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(5),
  LOGIN_LOCKOUT_SECONDS: z.coerce
    .number()
    .int()
    .min(1)
    .default(15 * 60),
  /*
   * PayHere (M6). All five are optional together: the gateway is not configured in development
   * or in tests, and the card endpoints answer 503 until it is. They are validated as a group
   * because a half-configured gateway is worse than an unconfigured one — it would build
   * checkout forms the gateway rejects, with "Unauthorized payment request" and nothing else.
   */
  PAYHERE_MODE: PayHereModeSchema.default('sandbox'),
  PAYHERE_MERCHANT_ID: z.string().trim().min(1).optional(),
  /** Per domain, from the PayHere portal. Never logged, never sent to a client. */
  PAYHERE_MERCHANT_SECRET: z.string().trim().min(1).optional(),
  /** Must be reachable from the public internet: PayHere calls it server-to-server. */
  PAYHERE_NOTIFY_URL: HttpUrlSchema.optional(),
  PAYHERE_RETURN_URL: HttpUrlSchema.optional(),
  PAYHERE_CANCEL_URL: HttpUrlSchema.optional(),
});

/**
 * The same schema, plus a check across several values at once.
 *
 * Kept as a second step rather than chained onto the object above, so the object stays one flat
 * list of variables that is read top to bottom.
 */
const EnvSchema = BaseEnvSchema.superRefine((env, ctx) => {
  /*
   * All five PayHere values, or none. One missing value would otherwise surface as a gateway
   * error on a real customer's payment rather than at start-up.
   */
  const keys = [
    'PAYHERE_MERCHANT_ID',
    'PAYHERE_MERCHANT_SECRET',
    'PAYHERE_NOTIFY_URL',
    'PAYHERE_RETURN_URL',
    'PAYHERE_CANCEL_URL',
  ] as const;
  const provided = keys.filter((key) => env[key] !== undefined);
  if (provided.length === 0 || provided.length === keys.length) return;
  for (const key of keys) {
    if (env[key] !== undefined) continue;
    ctx.addIssue({
      code: 'custom',
      path: [key],
      message: 'PayHere is only partly configured: set all five PAYHERE_* values, or none',
    });
  }
});

export type Env = z.infer<typeof EnvSchema>;

/** Reads and validates the environment once, at start-up. Fails fast with a readable message. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.') || 'env'}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return result.data;
}
