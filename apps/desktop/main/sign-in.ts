import { join } from 'node:path';
import { type AuthCallback, type FuseAuthInvokeApi, IPC_AUTH_CALLBACK_CHANNEL } from '@fuse/shared';
import { app, BrowserWindow, safeStorage, shell } from 'electron';
import { createSecretStore, isSignInAddress, readAuthCallback } from './auth.ts';

/** The callback the page has not taken yet. The browser may even start Fuse with it. */
let waiting: AuthCallback | null = null;

/** Lets the browser return to Fuse through `fuse://` addresses. */
export function registerProtocol(): void {
  // In development the program is Electron itself, which needs to know which app to open.
  if (app.isPackaged) app.setAsDefaultProtocolClient('fuse');
  else app.setAsDefaultProtocolClient('fuse', process.execPath, [app.getAppPath()]);
}

/** Looks for a sign-in result among addresses or command line arguments, and tells the page. */
export function receiveCallback(addresses: string[]): void {
  const callback = addresses.map(readAuthCallback).find((result) => result !== null);
  if (!callback) return;
  waiting = callback;
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(IPC_AUTH_CALLBACK_CHANNEL);
}

/** Call it when the app is ready: the operating system's encryption is not available before. */
export function createAuthHandlers(): FuseAuthInvokeApi {
  const secrets = createSecretStore(
    join(app.getPath('userData'), 'session.bin'),
    safeStorage.isEncryptionAvailable()
      ? { encrypt: (text) => safeStorage.encryptString(text), decrypt: (data) => safeStorage.decryptString(data) }
      : null,
  );
  return {
    async openSignIn(url) {
      if (!isSignInAddress(url, import.meta.env.VITE_SUPABASE_URL ?? '')) {
        throw new Error('That is not a sign-in page.');
      }
      await shell.openExternal(url);
    },
    async takeCallback() {
      const callback = waiting;
      waiting = null;
      return callback;
    },
    getItem: async (key) => secrets.get(key),
    setItem: async (key, value) => secrets.set(key, value),
    removeItem: async (key) => secrets.remove(key),
  };
}
