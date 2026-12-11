import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getRequiredSupabaseEnv } from './env';

export function createClient() {
  const cookieStore = cookies();
  const { url, anonKey } = getRequiredSupabaseEnv();

  return createServerClient(url, anonKey, {
    cookies: {
      get(name: string) {
        return cookieStore.get(name)?.value;
      },
      set(name: string, value: string, options: CookieOptions) {
        try {
          cookieStore.set({ name, value, ...options });
        } catch {
          // Em Server Components de leitura, mutações de cookies são ignoradas
        }
      },
      remove(name: string, options: CookieOptions) {
        try {
          cookieStore.set({ name, value: '', ...options, maxAge: 0 });
        } catch {
          // Em Server Components de leitura, mutações de cookies são ignoradas
        }
      },
    },
  });
}
