/**
 * Uploads a local list of API keys to the secrets of the Fuse proxy.
 *
 *   node scripts/upload-keys-to-cloudflare.mjs "C:\Users\you\Desktop\fuse-keys.txt"
 *
 * The list has one key per line under [nvidia], [groq], [mistral], [gonka], [cloudflare], [clod], and [inpherio].
 * [cloudflare] also needs a line `account_id=...`. Blank lines and everything after a # are ignored.
 *
 * The keys go to wrangler through stdin only. They are never printed, written to a file, or put into a command.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PROVIDERS = ['nvidia', 'groq', 'mistral', 'gonka', 'cloudflare', 'clod', 'inpherio'];
const ALIASES = { 'gonka broker': 'gonka', 'qwen3p5-9': 'clod' };
const SECRET = 'FUSE_KEY_POOL_JSON';
/** Cloudflare takes 5 KB per secret. */
const MAX_SECRET_BYTES = 5000;
const PROXY_FOLDER = fileURLToPath(new URL('../services/fuse-proxy', import.meta.url));

/** Accepts what people paste: quotes around the path, `~`, and the `\ ` that a macOS terminal makes of a space. */
export function resolvePath(argument, isWindows = process.platform === 'win32') {
  let path = argument.trim().replace(/^(['"])(.*)\1$/, '$2');
  if (path.startsWith('file://')) return fileURLToPath(path);
  if (!isWindows) path = path.replace(/\\ /g, ' ');
  return /^~(?=$|[\\/])/.test(path) ? join(homedir(), path.slice(1)) : resolve(path);
}

/** Notepad can save as UTF-16. */
const decode = (bytes) => (bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString('utf16le') : bytes.toString('utf8')).replace(/^\uFEFF/, '');

/** Errors name a line or a section, and never what a line holds. */
export function parseKeys(text) {
  const keys = Object.fromEntries(PROVIDERS.map((provider) => [provider, new Set()]));
  const skipped = [];
  let accountId = null;
  let provider = null;
  for (const [index, raw] of text.split(/\r\n|\r|\n/).entries()) {
    const line = raw.replace(/(^|\s)#.*$/, '').trim();
    if (!line) continue;
    const header = /^\[([^\]]*)\]$/.exec(line);
    if (header) {
      const name = header[1].trim().replace(/\s+/g, ' ').toLowerCase();
      provider = ALIASES[name] ?? name;
      if (!PROVIDERS.includes(provider)) {
        throw new Error(`Line ${index + 1}: there is no provider [${name}]. Use ${PROVIDERS.map((known) => `[${known}]`).join(', ')}.`);
      }
      continue;
    }
    if (!provider) throw new Error(`Line ${index + 1} comes before the first [provider] line.`);
    const account = provider === 'cloudflare' && /^account[_ ]?id\s*[=:]\s*(\S+)$/i.exec(line);
    if (account) accountId = account[1].replace(/^(['"])(.*)\1$/, '$2');
    else if (/^\S{8,}$/.test(line)) keys[provider].add(line);
    else skipped.push(index + 1);
  }
  if (keys.cloudflare.size > 0 && !accountId) throw new Error('[cloudflare] needs a line account_id=...');
  return { keys: Object.fromEntries(PROVIDERS.map((name) => [name, [...keys[name]]])), accountId, skipped };
}

/** JSON maps that fit into one secret each. The proxy merges them. */
export function splitPool({ keys, accountId }, maxBytes = MAX_SECRET_BYTES) {
  const parts = [];
  let part = {};
  for (const provider of PROVIDERS) {
    for (const key of keys[provider]) {
      const add = (target) => {
        if (provider === 'cloudflare') return { ...target, cloudflare: { accountId, keys: [...(target.cloudflare?.keys ?? []), key] } };
        return { ...target, [provider]: [...(target[provider] ?? []), key] };
      };
      let next = add(part);
      if (Buffer.byteLength(JSON.stringify(next)) > maxBytes) {
        parts.push(JSON.stringify(part));
        next = add({});
      }
      part = next;
    }
  }
  return [...parts, JSON.stringify(part)];
}

/** Runs wrangler in the proxy's folder, with `input` as its stdin. Returns what it printed. */
function runWrangler(args, input) {
  const { status, stdout, error } = spawnSync('npx', ['wrangler', ...args], {
    cwd: PROXY_FOLDER,
    input,
    encoding: 'utf8',
    // On Windows npx is a script, which only a shell can start. The arguments are fixed words from this file.
    shell: process.platform === 'win32',
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  if (error || status !== 0) throw new Error(`"npx wrangler ${args.join(' ')}" failed. Its message is above. Sign in with "npx wrangler login" and deploy the proxy first.`);
  return stdout;
}

export function upload(text, { run = runWrangler, print = console.log } = {}) {
  const pool = parseKeys(text);
  const total = Object.values(pool.keys).reduce((sum, list) => sum + list.length, 0);
  if (total === 0) throw new Error('There is no key in that file.');
  for (const provider of PROVIDERS) print(`${provider.padEnd(11)}${pool.keys[provider].length}`);
  if (pool.skipped.length > 0) print(`Skipped, because it cannot be a key: line ${pool.skipped.join(', ')}`);

  const names = splitPool(pool).map((json, index) => {
    const name = index === 0 ? SECRET : `${SECRET}_${index + 1}`;
    run(['secret', 'put', name], json);
    return name;
  });
  // A longer pool from before has parts that this one did not replace.
  const listed = run(['secret', 'list', '--format', 'json'], '');
  const known = JSON.parse(listed.slice(listed.indexOf('['), listed.lastIndexOf(']') + 1));
  for (const { name } of known) {
    if (/^FUSE_KEY_POOL_JSON(_\d+)?$/.test(name) && !names.includes(name)) run(['secret', 'delete', name], 'y\n');
  }
  print(`Uploaded ${total} keys as ${names.length === 1 ? 'one secret' : `${names.length} secrets`}: ${names.join(', ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node scripts/upload-keys-to-cloudflare.mjs "<path of the .txt file>"');
    const path = resolvePath(process.argv[2]);
    let bytes;
    try {
      bytes = readFileSync(path);
    } catch (error) {
      throw new Error(`Cannot read ${path} (${error.code}).`);
    }
    upload(decode(bytes));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
