/** Where the browser returns after a sign-in. Supabase must list it under Authentication > URL Configuration. */
export const AUTH_CALLBACK_URL = 'http://127.0.0.1:48291/auth/callback';

/** What the browser hands back after a sign-in: a one-time code, or why there is none. */
export type AuthCallback = { code: string } | { error: string };

/**
 * What sign-in needs from the desktop, exposed as `window.fuse.auth`. The page holds the Supabase client.
 * The three storage methods keep its session, encrypted by the operating system.
 */
export interface FuseAuthApi {
  isMock(): Promise<boolean>;
  /**
   * Listens at `AUTH_CALLBACK_URL` for up to 5 minutes, and opens the provider's page in the system browser.
   * Rejects any address that is not a Supabase sign-in.
   */
  startOAuth(oauthUrl: string): Promise<void>;
  /** Fires when the browser has come back, or when the time is up. Returns the unsubscribe function. */
  onCallback(listener: (callback: AuthCallback) => void): () => void;

  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export type FuseAuthInvokeApi = Omit<FuseAuthApi, 'onCallback'>;
