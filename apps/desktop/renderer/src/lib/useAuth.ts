import { AUTH_CALLBACK_URL, type AuthCallback, type FuseAuthApi } from '@fuse/shared';
import {
  type AuthError,
  createClient,
  isAuthRetryableFetchError,
  type Session,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { formatIpcError } from './format.ts';

export type AuthProvider = 'google' | 'github';

export interface Account {
  name: string;
  email: string | null;
  avatarUrl: string | null;
}

export type AuthState =
  | { status: 'loading' }
  /** `isNew` when the user signed in just now, and not in an earlier session. */
  | { status: 'signed-in'; account: Account; isNew: boolean }
  /** `waitingFor` is the provider whose page is open in the browser. */
  | { status: 'signed-out'; waitingFor: AuthProvider | null; error: string | null };

const { VITE_SUPABASE_URL: PROJECT_URL, VITE_SUPABASE_ANON_KEY: ANON_KEY } = import.meta.env;
const MOCK_KEY = 'fuse-local-session';
const localAccount: Account = { name: 'Local user', email: null, avatarUrl: null };
const SESSION_KEY = 'fuse-auth';
const NOT_SET_UP =
  'Sign-in is not set up. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to apps/desktop/.env, then restart Fuse.';

let client: SupabaseClient | null = null;

/** One client for the whole page: two would renew the same session at once. */
function getClient(bridge: FuseAuthApi): SupabaseClient | null {
  if (!PROJECT_URL || !ANON_KEY) return null;
  client ??= createClient(PROJECT_URL, ANON_KEY, {
    auth: {
      flowType: 'pkce',
      storage: bridge,
      storageKey: SESSION_KEY,
      // The result arrives through the bridge, never in the page's own address.
      detectSessionInUrl: false,
    },
  });
  return client;
}

function readAccount({ email, user_metadata: details }: User): Account {
  const find = (...keys: string[]): string | null =>
    keys
      .map((key): unknown => details[key])
      .find((value): value is string => typeof value === 'string' && value !== '') ?? null;
  return {
    name: find('full_name', 'name', 'user_name') ?? email ?? 'Signed in',
    email: email ?? null,
    avatarUrl: find('avatar_url', 'picture'),
  };
}

const explain = (error: AuthError): string =>
  isAuthRetryableFetchError(error)
    ? 'Could not reach the sign-in server. Check your connection, then try again.'
    : `Could not finish signing in: ${error.message}`;

/** Who is signed in. The session outlives a restart and also opens without a connection. */
export function useAuth(bridge: FuseAuthApi | null) {
  const [mock, setMock] = useState(false);
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  /** A late or stray failure never signs anyone out. */
  const fail = (error: string) =>
    setState((prev) => (prev.status === 'signed-in' ? prev : { status: 'signed-out', waitingFor: null, error }));

  useEffect(() => {
    if (!bridge) return;
    let active = true;
    let stopListening = () => {};

    const finishSignIn = async (auth: SupabaseClient['auth'], callback: AuthCallback) => {
      if ('error' in callback) {
        // The browser can fail long after the user pressed Cancel. That is no news to them.
        setState((prev) =>
          prev.status === 'signed-out' && prev.waitingFor ? { ...prev, waitingFor: null, error: callback.error } : prev,
        );
        return;
      }
      const { error } = await auth.exchangeCodeForSession(callback.code);
      if (error) fail(explain(error));
    };

    const start = async () => {
      const local = await bridge.isMock();
      if (!active) return;
      setMock(local);
      if (local) {
        setState(localStorage.getItem(MOCK_KEY)
          ? { status: 'signed-in', account: localAccount, isNew: false }
          : { status: 'signed-out', waitingFor: null, error: null });
        return;
      }
      const stored = await bridge.getItem(SESSION_KEY);
      if (!active) return;
      const auth = getClient(bridge)?.auth;
      if (!auth) return fail(NOT_SET_UP);
      // Renewing an expired session takes long without a connection, so show the app first.
      const user = stored ? (JSON.parse(stored) as Partial<Session>).user : undefined;
      if (user) setState({ status: 'signed-in', account: readAccount(user), isNew: false });

      const { subscription } = auth.onAuthStateChange((_event, session) => {
        if (session) {
          setState((prev) => ({
            status: 'signed-in',
            account: readAccount(session.user),
            isNew: prev.status === 'signed-in' ? prev.isNew : prev.status === 'signed-out',
          }));
          return;
        }
        // Offline there may be no usable session now, but it is still stored. Only a missing one means signed out.
        void bridge.getItem(SESSION_KEY).then((kept) => {
          if (kept !== null) return;
          setState((prev) =>
            prev.status === 'signed-out' ? prev : { status: 'signed-out', waitingFor: null, error: null },
          );
        });
      }).data;
      const stopCallbacks = bridge.onCallback((callback) => void finishSignIn(auth, callback));
      stopListening = () => {
        subscription.unsubscribe();
        stopCallbacks();
      };
    };
    start().catch((reason: unknown) => fail(formatIpcError(reason)));

    return () => {
      active = false;
      stopListening();
    };
  }, [bridge]);

  async function signIn(provider: AuthProvider): Promise<void> {
    const auth = bridge && getClient(bridge)?.auth;
    if (!auth) return fail(NOT_SET_UP);
    setState({ status: 'signed-out', waitingFor: provider, error: null });
    try {
      const { data, error } = await auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: AUTH_CALLBACK_URL,
          skipBrowserRedirect: true,
          // Otherwise the browser signs the last account in again, with no way to pick another.
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) throw error;
      await bridge.startOAuth(data.url);
    } catch (reason: unknown) {
      fail(formatIpcError(reason));
    }
  }

  return {
    state,
    signIn,
    signInLocally: mock ? () => {
      localStorage.setItem(MOCK_KEY, '1');
      setState({ status: 'signed-in', account: localAccount, isNew: true });
    } : undefined,
    cancelSignIn: () => setState({ status: 'signed-out', waitingFor: null, error: null }),
    /** Signs this PC out at once, with or without a connection. */
    signOut: async () => {
      if (!bridge) return;
      setState({ status: 'signed-out', waitingFor: null, error: null });
      if (mock) return localStorage.removeItem(MOCK_KEY);
      // Offline, the library retries a renewal for half a minute before it gets to this. Do not leave the session on disk until then.
      const ended = getClient(bridge)?.auth.signOut({ scope: 'local' });
      await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 500))]);
      await bridge.removeItem(SESSION_KEY);
    },
  };
}
