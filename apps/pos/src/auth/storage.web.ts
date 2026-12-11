import { UserSchema } from '@jogylink/shared';
import { z } from 'zod';
import type { SessionStorage } from './types';

const KEY = 'jogylink.session';
const StoredSchema = z.object({ token: z.string().min(1), user: UserSchema });

// Browser sessions last for this tab; native builds retain Android SecureStore.
export const secureSessionStorage: SessionStorage = {
  async load() {
    if (typeof window === 'undefined') return null;
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    try {
      const parsed = StoredSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  },
  async save(session) {
    window.sessionStorage.setItem(KEY, JSON.stringify(session));
  },
  async clear() {
    window.sessionStorage.removeItem(KEY);
  },
};
