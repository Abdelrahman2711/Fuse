import { join } from 'node:path';
import { type AuthCallback, type FuseAuthInvokeApi, IPC_AUTH_CALLBACK_CHANNEL } from '@fuse/shared';
import { app, BrowserWindow, safeStorage, shell } from 'electron';
import { createSecretStore, isSignInAddress, systemCipher } from './auth.ts';
import { createCallbackServer } from './callback-server.ts';

function sendCallback(callback: AuthCallback): void {
  for (const window of BrowserWindow.getAllWindows()) window.webContents.send(IPC_AUTH_CALLBACK_CHANNEL, callback);
}

/** Call it when the app is ready. */
export async function createAuthHandlers(showWindow: () => void, mock: boolean): Promise<FuseAuthInvokeApi> {
  const callbackServer = createCallbackServer({
    onReturn: (callback) => {
      sendCallback(callback);
      showWindow();
    },
    onTimeout: () => sendCallback({ error: 'The browser did not come back in 5 minutes. Try again.' }),
  });
  const secrets = createSecretStore(join(app.getPath('userData'), 'session.bin'), await systemCipher(safeStorage));
  return {
    isMock: async () => mock,
    async startOAuth(oauthUrl) {
      if (!isSignInAddress(oauthUrl, import.meta.env.VITE_SUPABASE_URL ?? '')) {
        throw new Error('That is not a sign-in page.');
      }
      await callbackServer.start();
      await shell.openExternal(oauthUrl);
    },
    getItem: async (key) => secrets.get(key),
    setItem: async (key, value) => secrets.set(key, value),
    removeItem: async (key) => secrets.remove(key),
  };
}
