'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button, FormField } from '@jogylink/ui';
import { trackingTokenFrom } from '../../../lib/track-link';

/** The "Track your order" box on W1: paste the link from the order SMS, go to W7. */
export function TrackForm() {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = trackingTokenFrom(value);
    if (!token) {
      setError('Paste the whole tracking link from your order SMS. It contains “/track/”.');
      return;
    }
    setError('');
    router.push(`/track/${token}`);
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start"
    >
      <div className="flex-1">
        <FormField
          label="Tracking link from your SMS"
          name="tracking-link"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          error={error || undefined}
          helperText="We send it by SMS as soon as your order is placed."
        />
      </div>
      {/* Secondary: the hero's "Shop now" is this screen's one primary action. */}
      <Button type="submit" variant="secondary" size="web" className="sm:mt-7">
        Track order
      </Button>
    </form>
  );
}
