/** What the browser hands back after a sign-in: a one-time code, or why there is none. */
export type AuthCallback = { code: string } | { error: string };

/**
 * What sign-in needs from the desktop, exposed as `window.fuse.auth`. The page holds the Supabase client.
 * The three storage methods keep its session, encrypted by the operating system.
 */
export interface FuseAuthApi {
  /** Opens the provider's page in the system browser. Rejects any address that is not a Supabase sign-in. */
  openSignIn(url: string): Promise<void>;
  /** Fires when the browser has come back to `fuse://auth/callback`. Returns the unsubscribe function. */
  onCallback(listener: () => void): () => void;
  /** The waiting callback, handed out once. It may have arrived before the page loaded. */
  takeCallback(): Promise<AuthCallback | null>;

  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export type FuseAuthInvokeApi = Omit<FuseAuthApi, 'onCallback'>;
