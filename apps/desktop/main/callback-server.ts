import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { AUTH_CALLBACK_URL, type AuthCallback } from '@fuse/shared';
import { readAuthCallback } from './auth.ts';

const TIMEOUT_MS = 5 * 60 * 1000;

/** Never put anything from the request in here: any page in the browser can call this address. */
function renderPage(message: string): string {
  // The logo is a copy of FuseLogo.tsx, because this page cannot load anything from the app.
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <link rel="icon" href="data:,">
    <title>Fuse</title>
    <style>
      :root { color-scheme: dark; }
      body { margin: 0; min-height: 100vh; display: grid; place-content: center; justify-items: center; gap: 16px; padding: 24px; box-sizing: border-box; background: linear-gradient(160deg, #1a1e29, #121318 45%); color: #f2f4f8; font-family: Inter, "Segoe UI", system-ui, sans-serif; text-align: center; }
      h1 { margin: 0; font-size: 26px; line-height: 32px; font-weight: 300; letter-spacing: -0.02em; }
    </style>
  </head>
  <body>
    <svg width="72" height="72" viewBox="0 0 100 100" aria-hidden="true">
      <polygon points="17,42 47,12 47,34 17,64" fill="#1D4ED8"/>
      <polygon points="35,54 65,24 65,46 35,76" fill="#2563EB"/>
      <polygon points="53,66 83,36 83,58 53,88" fill="#60A5FA"/>
    </svg>
    <h1>${message}</h1>
  </body>
</html>`;
}

interface CallbackServerOptions {
  /** The browser came back, with a code or with the reason there is none. */
  onReturn: (callback: AuthCallback) => void;
  onTimeout: () => void;
  address?: string;
  timeoutMs?: number;
}

/** Catches the browser's return from a sign-in. It listens on this PC only, and only while a sign-in is open. */
export function createCallbackServer({
  onReturn,
  onTimeout,
  address = AUTH_CALLBACK_URL,
  timeoutMs = TIMEOUT_MS,
}: CallbackServerOptions) {
  const { hostname, port } = new URL(address);
  let server: Server | null = null;
  let timer: NodeJS.Timeout | undefined;

  function stop(): void {
    clearTimeout(timer);
    server?.close();
    server = null;
  }

  return {
    /** A sign-in that is already open shares its server with the new one, and the time starts again. */
    async start(): Promise<void> {
      clearTimeout(timer);
      timer = setTimeout(() => {
        stop();
        onTimeout();
      }, timeoutMs);
      if (server) return;

      const opened = createServer((request, response) => {
        const callback = request.method === 'GET' ? readAuthCallback(request.url ?? '') : null;
        // A second request can still arrive on a connection from before the first one ended the sign-in.
        if (!callback || server !== opened) {
          response.writeHead(404, { connection: 'close' }).end();
          return;
        }
        stop();
        response.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
          'cache-control': 'no-store',
          connection: 'close',
        });
        const message =
          'code' in callback
            ? 'Signed in to Fuse — you can close this tab.'
            : 'Sign-in did not finish — you can close this tab and try again in Fuse.';
        // A browser opens spare connections, and they would keep the server alive.
        response.end(renderPage(message), () => opened.closeAllConnections());
        onReturn(callback);
      });
      server = opened;
      opened.listen(Number(port), hostname);
      try {
        await once(opened, 'listening');
      } catch (error) {
        stop();
        console.warn('Could not wait for the browser:', error);
        throw new Error(`Port ${port} is not free, and sign-in needs it. Close the app that uses it, then try again.`);
      }
    },
  };
}
