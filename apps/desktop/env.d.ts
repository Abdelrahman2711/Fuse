/** From `.env`, for the main process and the page. Undefined when the file or the line is missing. */
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** The address of Fuse's cloud proxy. Public: it holds no key. */
  readonly VITE_FUSE_PROXY_URL?: string;
}
