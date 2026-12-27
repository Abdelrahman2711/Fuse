import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { SafeStorage } from 'electron';
import { AUTH_CALLBACK_URL, type AuthCallback } from '@fuse/shared';

const MAX_ERROR_CHARS = 200;

/** The sign-in result in a request to the callback server, or null for a request to any other path. */
export function readAuthCallback(path: string): AuthCallback | null {
  if (!URL.canParse(path, AUTH_CALLBACK_URL)) return null;
  const { pathname, searchParams } = new URL(path, AUTH_CALLBACK_URL);
  if (pathname !== new URL(AUTH_CALLBACK_URL).pathname) return null;
  const code = searchParams.get('code');
  if (code) return { code };
  if (searchParams.get('error') === 'access_denied') return { error: 'Sign-in was cancelled in the browser.' };
  const reason = searchParams.get('error_description') || 'The browser sent no sign-in code.';
  return { error: reason.slice(0, MAX_ERROR_CHARS) };
}

/** The page may open only its own Supabase sign-in in the browser, never an address of its choice. */
export function isSignInAddress(address: unknown, supabaseUrl: string): address is string {
  if (typeof address !== 'string' || !URL.canParse(address) || !URL.canParse(supabaseUrl)) return false;
  const { origin, pathname } = new URL(address);
  return origin === new URL(supabaseUrl).origin && pathname === '/auth/v1/authorize';
}

export interface Cipher {
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

/** The operating system's encryption, or null without one. Call it when the app is ready: it is not available before. */
export async function systemCipher(
  safeStorage: Pick<SafeStorage, 'isAsyncEncryptionAvailable' | 'encryptString' | 'decryptString'>,
): Promise<Cipher | null> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) return null;
  return { encrypt: (text) => safeStorage.encryptString(text), decrypt: (data) => safeStorage.decryptString(data) };
}

/**
 * A few named secrets in one encrypted file. Without a cipher they stay in memory, so they are gone
 * after a restart, but never on disk in plain text.
 */
export function createSecretStore(path: string, cipher: Cipher | null) {
  let items = new Map<string, string>();
  if (cipher) {
    try {
      items = new Map(JSON.parse(cipher.decrypt(readFileSync(path))) as [string, string][]);
    } catch (error) {
      // The first start has no file. One that another user or PC wrote cannot be read, so sign in again.
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        console.warn('Could not read the saved session.');
      }
    }
  }

  function save(): void {
    if (!cipher) return;
    const temporary = `${path}.tmp`;
    writeFileSync(temporary, cipher.encrypt(JSON.stringify([...items])));
    renameSync(temporary, path);
  }

  return {
    get: (key: string): string | null => items.get(key) ?? null,
    set(key: string, value: string): void {
      items.set(key, value);
      save();
    },
    remove(key: string): void {
      if (items.delete(key)) save();
    },
  };
}
