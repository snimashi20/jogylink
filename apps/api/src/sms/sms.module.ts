import { Module } from '@nestjs/common';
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
      useFactory: (config: SmsConfig) =>
        config.SMS_API_KEY && process.env.NODE_ENV !== 'test'
          ? new TextLkSmsSender(config.SMS_API_KEY, config.SMS_SENDER_ID)
          : new LogSmsSender(),
    },
  ],
  exports: [SMS_CONFIG, SMS_SENDER],
})
export class SmsModule {}
