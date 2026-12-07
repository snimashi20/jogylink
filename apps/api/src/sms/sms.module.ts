import { Logger, Module } from '@nestjs/common';
import { loadSmsConfig, SMS_CONFIG, type SmsConfig } from './sms.config';
import { LogSmsSender, SMS_SENDER, TextLkSmsSender } from './sms-sender';

/**
 * M8 — SMS. With SMS_API_KEY set, messages go through Text.lk; without it, only to the log.
 * Tests never send a real SMS, even if a key happens to be set on the machine.
 */
@Module({
  providers: [
    { provide: SMS_CONFIG, useFactory: () => loadSmsConfig(process.env) },
    {
      provide: SMS_SENDER,
      inject: [SMS_CONFIG],
      useFactory: (config: SmsConfig) => {
        warnIfMisconfigured(config, process.env.NODE_ENV);
        return config.SMS_API_KEY && process.env.NODE_ENV !== 'test'
          ? new TextLkSmsSender(config.SMS_API_KEY, config.SMS_SENDER_ID)
          : new LogSmsSender(process.env.NODE_ENV !== 'production');
      },
    },
  ],
  exports: [SMS_CONFIG, SMS_SENDER],
})
export class SmsModule {}

/**
 * SMS must never stop the API from starting, but in production a missing setting must not be
 * silent either: the SMS is the only way a customer receives their tracking link.
 * Returns the warnings (for tests).
 */
export function warnIfMisconfigured(config: SmsConfig, nodeEnv: string | undefined): string[] {
  if (nodeEnv !== 'production') return [];
  const warnings: string[] = [];
  if (!config.SMS_API_KEY) {
    warnings.push('SMS_API_KEY is not set: order SMS will only be logged, no customer gets a text');
  }
  // example.com is the placeholder docs/hosting.md says to use until the website exists.
  if (/\/\/(localhost|127\.0\.0\.1|(www\.)?example\.com)\b/.test(config.WEB_PUBLIC_URL)) {
    warnings.push(
      `WEB_PUBLIC_URL is ${config.WEB_PUBLIC_URL}: tracking links in SMS will not work for customers`,
    );
  }
  for (const w of warnings) new Logger('SmsModule').warn(w);
  return warnings;
}
