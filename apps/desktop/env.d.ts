/** From `.env`, for the main process and the page. Undefined when the file or the line is missing. */
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}
