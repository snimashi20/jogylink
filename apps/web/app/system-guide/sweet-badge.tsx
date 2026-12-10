'use client';

import { ProductIllustration } from '@jogylink/ui';

/**
 * The system guide page runs on the server, but the shared UI package's index also loads
 * client-only components (modals, form fields). Importing it from this client file keeps
 * the server page free of those imports.
 */
export function SweetBadge({ name }: { name: string }) {
  return <ProductIllustration name={name} label={name} className="size-full" />;
}
