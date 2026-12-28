import { createHash } from 'node:crypto';
import { readFile, readdir, lstat } from 'node:fs/promises';
import { dirname, join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const script = 'checks/deployment-preflight.mjs';
const baseline = '7e5f52108a6c70ff90bb7839b90650da7d90ab5b';
const production = {
  worker: 'drum-remover', origin: 'https://drum-remover.zifanwang96.workers.dev',
  binding: 'DB', databaseName: 'drum-remover-production', databaseId: 'e189d626-35d5-40e1-9832-016f46f780ae',
};
const preview = {
  worker: 'drum-remover-preview', origin: 'https://prj-47923232-4ba-drum-remover.shipsite-preview.dev',
  binding: 'DB', databaseName: 'drum-remover-preview', databaseId: 'b56e7ac1-bea0-475b-a0c9-09ec6dc631c1',
};
const model = {
  url: 'https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/d54ed9eb60e258ea82131c6ee14578628816456a/htdemucs_fp16weights.onnx',
  sha256: 'd05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a', bytes: 165612636,
};
const runtime = {
  'ort-wasm-simd-threaded.mjs': '30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8',
  'ort-wasm-simd-threaded.wasm': '71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4',
};
const digest = data => createHash('sha256').update(data).digest('hex');
const read = path => readFile(join(root, path), 'utf8');
const json = async path => JSON.parse(await read(path));
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const help = `Read-only deployment preflight (Node >=22.13)

  node checks/deployment-preflight.mjs preview [--dist DIR | --url ORIGIN] [--evidence FILE|-]
  node checks/deployment-preflight.mjs production --evidence FILE|- [--dist DIR]
  node checks/deployment-preflight.mjs --help

Default: inspect the existing dist export, without building it. --url is only
for the configured Link preview origin: ${preview.origin}
Only static GETs to that exact origin are allowed. No redirects, browser,
external model downloads, API calls, authentication or deployment commands.
Production checks the local candidate export, never the live site's assets.
Exit 0 = checks passed; 1 = failed or uncertain; 2 = invalid arguments.

Evidence is JSON from the trusted runtime, not from the candidate repository.
Use '-' for stdin or an absolute protected file outside the checkout. Do not
include credentials. For production the runtime must set SHIPSITE_VERSION_ID
and SHIPSITE_PREFLIGHT_NONCE (fresh, single-use, at least 16 characters),
independently verify the sealed candidate, and supply a new observation after
checking remote main, deployment history and Cloudflare immediately before
release. Do not cache/reuse a successful gate or an observation. The runtime
must reject reused nonces and hold the same candidate and target through release.
Preview evidence is optional; if supplied, the same evidence checks apply.

Required evidence fields (all IDs are strings; timestamps are Unix ms):
  observedAt, nonce, mainSha, approvedAccountId, approvedWorkerId,
  approvedDeploymentId, approvedVersionId, approvedBindingsSha256,
  candidate: {versionId, sourceSha, parentSha, addedFiles, modifiedFiles,
    deletedFiles, scriptSha256, distSha256, sealed, previouslyReleased},
  target: {worker, origin, binding, databaseName, databaseId},
  preview: {worker, origin, binding, databaseName, databaseId},
  live: {accountId, workerId, deploymentId, versionId, bindingsSha256,
    worker, origin, binding, databaseName, databaseId, trafficPercent}

Approved fields must come from the frozen original live snapshot, NOT the
current observation. bindingsSha256 is the runtime's digest of the complete
canonical binding snapshot (same normalization for approved and observed).
The target is the intended production target even in preview evidence.
mainSha and candidate.parentSha must equal ${baseline}.
sourceSha is the sealed task commit (40 lowercase hex), distinct from main;
its complete diff must add only ${script}. sealed must be true,
previouslyReleased must be false (verified against release history).
scriptSha256 hashes this file. distSha256 hashes each regular file in the
export ordered by relative POSIX path (JS string order), concatenating
JSON.stringify([path, lowercase SHA-256 of bytes]) plus LF per file, UTF-8.
The local export digest is printed for comparison, never as proof of origin.
Evidence expires after 60 seconds. Missing or conflicting evidence fails closed.
`;

class Diagnostic extends Error {}
function requireCheck(condition, message) {
  if (!condition) throw new Diagnostic(message);
}
const ok = message => console.log(`OK ${message}`);
let phase = 'arguments';
function options(args) {
  const mode = args.shift();
  requireCheck(['preview', 'production'].includes(mode), 'expected preview or production; see --help');
  const result = { mode };
  while (args.length) {
    const flag = args.shift();
    const value = args.shift();
    requireCheck(['--dist', '--url', '--evidence'].includes(flag) && value && !value.startsWith('--') && !Object.hasOwn(result, flag.slice(2)), 'invalid or duplicate option; see --help');
    result[flag.slice(2)] = value;
  }
  requireCheck(!result.url || (!result.dist && mode === 'preview' && [preview.origin, preview.origin + '/'].includes(result.url)), 'only the configured Link preview origin is allowed; --url and --dist are exclusive');
  return result;
}

// Parse only the TOML subset used by this pinned Wrangler file. Unknown or
// repeated tables/keys must not silently change the effective target.
function wrangler(source) {
  const tables = new Map([['', Object.create(null)]]);
  let section = '';
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const heading = /^(\[{1,2})([a-zA-Z0-9_.]+)(\]{1,2})$/.exec(line);
    if (heading) {
      section = heading[2];
      requireCheck(heading[1].length === heading[3].length && (heading[1].length === 2) === /(?:^|\.)d1_databases$/.test(section) && !tables.has(section), `wrangler.toml:${index + 1}: ambiguous or duplicate table`);
      tables.set(section, Object.create(null));
      continue;
    }
    const entry = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*("[^"\\]*"|true|false|\["nodejs_compat"\])$/.exec(line);
    requireCheck(entry && !Object.hasOwn(tables.get(section), entry[1]), `wrangler.toml:${index + 1}: unsupported or duplicate setting`);
    tables.get(section)[entry[1]] = JSON.parse(entry[2]);
  }
  const expected = new Map();
  for (const [prefix, target, env, db] of [['', production, 'production', preview], ['env.preview', preview, 'preview', preview], ['env.production', production, 'production', production]]) {
    const key = name => prefix ? `${prefix}.${name}` : name;
    expected.set(prefix, {name: target.worker, workers_dev: true, ...(!prefix ? {main: 'worker.mjs', compatibility_date: '2026-07-01', compatibility_flags: ['nodejs_compat']} : {})});
    expected.set(key('vars'), {NEXT_PUBLIC_SITE_URL: target.origin, SHIPSITE_ENVIRONMENT: env});
    expected.set(key('assets'), {directory: 'dist', binding: 'ASSETS', run_worker_first: true, not_found_handling: '404-page'});
    expected.set(key('observability'), {enabled: true});
    expected.set(key('version_metadata'), {binding: 'CF_VERSION_METADATA'});
    expected.set(key('d1_databases'), {binding: db.binding, database_name: db.databaseName, database_id: db.databaseId});
  }
  const prodId = tables.get('env.production.d1_databases')?.database_id;
  const previewId = tables.get('env.preview.d1_databases')?.database_id;
  requireCheck(prodId && previewId && prodId.toLowerCase() !== previewId.toLowerCase(), 'D1: production and preview must have distinct physical database IDs');
  for (const [name, values] of expected) {
    const actual = tables.get(name);
    requireCheck(actual, `wrangler.toml: missing ${name || 'root'} table`);
    for (const [field, value] of Object.entries(values)) {
      requireCheck(isDeepStrictEqual(actual[field], value), `wrangler.toml: ${name || 'root'}.${field} differs from approved baseline`);
    }
    requireCheck(Object.keys(actual).length === Object.keys(values).length, `wrangler.toml: unexpected setting in ${name || 'root'}`);
  }
  requireCheck(tables.size === expected.size, 'wrangler.toml: unexpected target or binding table');
}

function safePath(path) {
  if (path === '/') return true;
  return typeof path === 'string' && /^\/[A-Za-z0-9_@.\/-]+$/.test(path) && !path.includes('//') && !path.split('/').some(p => p === '.' || p === '..') && !/^\/api(?:\/|$)/i.test(path);
}
function locationLabel(path) {
  return safePath(path) && path.length <= 180 ? path : '[invalid path]';
}
async function exportFiles(directory) {
  const files = new Map();
  async function walk(dir, prefix) {
    requireCheck((await lstat(dir)).isDirectory(), 'export must be a regular directory, without symlinks');
    for (const item of await readdir(dir, {withFileTypes: true})) {
      const name = prefix + item.name;
      const path = join(dir, item.name);
      if (item.isDirectory()) await walk(path, name + '/');
      else {
        requireCheck(item.isFile(), 'export contains a symlink or non-regular file');
        files.set(name, path);
      }
    }
  }
  await walk(directory, '');
  const hash = createHash('sha256');
  for (const name of [...files.keys()].sort()) {
    hash.update(JSON.stringify([name, digest(await readFile(files.get(name)))]) + '\n');
  }
  return {files, sha256: hash.digest('hex')};
}

function reader(opts, local, routes) {
  const cache = new Map();
  let workerVersion;
  async function load(path) {
    const label = locationLabel(path);
    requireCheck(safePath(path), 'unsafe static path');
    const page = routes.has(path);
    requireCheck(page || path === '/sitemap.xml' || /^\/(?:_next\/static|__shipsite\/static|images|brand|inference|fonts|icons)\/[A-Za-z0-9_@.\/-]+\.(?:js|mjs|css|wasm|svg|png|ico|webp|avif|jpe?g|woff2?|ttf|otf)$/i.test(path) || /^\/[\w.-]+\.(?:ico|svg|png|webmanifest|xml|txt)$/i.test(path), `unapproved static path: ${label}`);
    let bytes;
    if (local) {
      const file = local.files.get(path.slice(1) + (page ? 'index.html' : ''));
      requireCheck(file, `missing export: ${label}`);
      bytes = await readFile(file);
    } else {
      const response = await fetch(preview.origin + path, {method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30000)});
      requireCheck(response.status === 200 && !response.redirected && response.body, `preview GET ${label}: expected HTTP 200`);
      const version = response.headers.get('x-shipsite-worker-version');
      if (version) {
        requireCheck(!workerVersion || workerVersion === version, 'preview Worker changed during inspection');
        workerVersion = version;
      }
      const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      if (page) requireCheck(type === 'text/html', `wrong page MIME: ${label}`);
      if (/\.m?js$/.test(path)) requireCheck(['application/javascript', 'text/javascript'].includes(type), `wrong JavaScript MIME: ${label}`);
      if (path.endsWith('.wasm')) requireCheck(type === 'application/wasm', `wrong WASM MIME: ${label}`);
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        requireCheck(size <= 32 * 1024 * 1024, `oversized preview asset: ${label}`);
        chunks.push(chunk);
      }
      bytes = Buffer.concat(chunks);
    }
    requireCheck(bytes.length > 0, `empty export: ${label}`);
    const html = /^\s*(?:<!doctype\s+html|<html\b)/i.test(bytes.subarray(0, 512).toString());
    requireCheck(page ? html : !html, `unexpected HTML or fallback response: ${label}`);
    return bytes;
  }
  return async path => {
    if (!cache.has(path)) cache.set(path, load(path));
    try { return await cache.get(path); }
    catch (error) {
      if (error instanceof Diagnostic) throw error;
      throw new Diagnostic(`could not read static resource: ${locationLabel(path)}`);
    }
  };
}

function decode(value) {
  return value.replace(/&(?:amp|quot|apos|lt|gt|#x[\da-f]+|#\d+);/gi, token => {
    const key = token.slice(1, -1).toLowerCase();
    if (key.startsWith('#')) return String.fromCodePoint(key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1)));
    return {amp: '&', quot: '"', apos: "'", lt: '<', gt: '>'}[key];
  });
}
function attributes(tag) {
  const result = Object.create(null);
  for (const match of tag.matchAll(/\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    const key = match[1].toLowerCase();
    requireCheck(!Object.hasOwn(result, key), 'duplicate HTML attribute');
    result[key] = decode(match[2] ?? match[3] ?? match[4]);
  }
  return result;
}
function walkStrings(value, visit, key = '') {
  if (typeof value === 'string') visit(value, key);
  else if (value && typeof value === 'object') for (const [name, child] of Object.entries(value)) walkStrings(child, visit, name);
}
async function checkPages(site, routes, get, mode) {
  const assets = new Set();
  const anchors = new Map();
  const fragments = [];
  const allowedOrigins = mode === 'preview' ? [production.origin, preview.origin] : [production.origin];
  let canonicalOrigin;
  function canonical(value, path, source) {
    const origin = allowedOrigins.find(item => value === item + path);
    requireCheck(origin && (!canonicalOrigin || origin === canonicalOrigin), `${source}: incorrect or inconsistent canonical domain/path`);
    canonicalOrigin = origin;
  }
  function link(raw, from, source, resource = false) {
    requireCheck(typeof raw === 'string' && raw.trim() && !/[\\\x00-\x1f]/.test(raw), `${source}: malformed link`);
    if (/^(?:mailto:|tel:)/i.test(raw) || (resource && /^data:image\//i.test(raw))) return;
    let url;
    try { url = new URL(raw, production.origin + from); } catch { throw new Diagnostic(`${source}: malformed URL`); }
    requireCheck(url.protocol === 'https:' && !url.username && !url.password, `${source}: unsafe URL or incorrect protocol`);
    if (!allowedOrigins.includes(url.origin)) {
      const external = ['https://github.com', 'https://vocalremover.org', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com', 'https://shipsite.ai', 'https://www.shipsite.ai'];
      requireCheck(external.includes(url.origin), `${source}: unexpected domain reference`);
      return;
    }
    const path = url.pathname;
    requireCheck(safePath(path), `${source}: invalid internal path`);
    if (routes.has(path)) {
      requireCheck(!resource, `${source}: resource points to a page`);
      if (url.hash.length > 1) fragments.push({path, id: decodeURIComponent(url.hash.slice(1)), source});
    } else {
      requireCheck(/\.[A-Za-z0-9]+$/.test(path), `${source}: broken internal link ${locationLabel(path)}`);
      assets.add(path);
    }
  }
  walkStrings(site, (value, key) => { if (key === 'href') link(value, '/', 'lib/site-config.json'); });
  for (const route of site.routes) {
    const path = route.path;
    phase = `page ${path}`;
    const source = `content/${route.contentKey}.json`;
    const content = await json(source);
    walkStrings(content, (value, key) => {
      if (key === 'href') link(value, path, source);
      if (key === 'url') requireCheck(value === production.origin + path, `${source}: incorrect official URL`);
      for (const match of value.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) link(match[1], path, source);
    });
    const html = (await get(path)).toString('utf8');
    const ids = new Set();
    anchors.set(path, ids);
    let canonicals = 0;
    const markup = html.replace(/<!--[\s\S]*?-->/g, '').replace(/(<(?:script|style)\b[^>]*>)[\s\S]*?<\/(?:script|style)\s*>/gi, '$1');
    for (const match of markup.matchAll(/<([a-z][\w:-]*)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
      const tag = match[1].toLowerCase();
      const attrs = attributes(match[0]);
      const where = `${path} <${tag}>`;
      if (attrs.id) ids.add(attrs.id);
      if (tag === 'a' && attrs.name) ids.add(attrs.name);
      requireCheck(tag !== 'base', `${where}: unexpected base URL override`);
      if (tag === 'link' && attrs.rel?.toLowerCase() === 'canonical') {
        canonical(attrs.href, path, where);
        canonicals++;
      } else if (tag === 'meta' && attrs.property?.toLowerCase() === 'og:url') {
        canonical(attrs.content, path, where);
      } else if (tag === 'a' && attrs.href !== undefined) link(attrs.href, path, where);
      else if (tag === 'link' && attrs.href !== undefined) {
        const relation = attrs.rel?.toLowerCase();
        if (relation === 'alternate') link(attrs.href, path, where);
        else if (!['preconnect', 'dns-prefetch'].includes(relation)) link(attrs.href, path, where, true);
      }
      if (attrs.src !== undefined && ['img', 'script', 'source', 'video', 'audio'].includes(tag)) link(attrs.src, path, where, true);
      if (attrs.srcset && !attrs.srcset.startsWith('data:')) {
        for (const item of attrs.srcset.split(',')) link(item.trim().split(/\s+/)[0], path, where, true);
      }
    }
    requireCheck(canonicals === 1, `${path}: expected exactly one canonical link`);
    for (const block of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      if (attributes(' ' + block[1]).type !== 'application/ld+json') continue;
      walkStrings(JSON.parse(block[2]), (value, key) => {
        if (key === 'url') {
          requireCheck(allowedOrigins.some(origin => value.startsWith(origin + '/')), `${path}: wrong structured-data domain`);
          link(value, path, `${path} JSON-LD`);
        }
      });
    }
  }
  for (const {path, id, source} of fragments) requireCheck(anchors.get(path)?.has(id), `${source}: missing fragment on ${path}`);
  phase = 'sitemap';
  const sitemap = (await get('/sitemap.xml')).toString('utf8');
  const urls = [...sitemap.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map(match => decode(match[1]));
  const expected = site.routes.filter(route => route.index !== false).map(route => canonicalOrigin + route.path);
  requireCheck(isDeepStrictEqual(urls.sort(), expected.sort()), 'sitemap.xml: incorrect domain, missing or unexpected route');
  phase = 'linked static assets';
  const manifest = await json('asset-manifest.json');
  requireCheck(Array.isArray(manifest.missing) && !manifest.missing.length, 'asset-manifest.json: missing assets');
  for (const path of [...manifest.available, ...Object.values(await json('lib/static-assets.json'))]) assets.add(path);
  for (const path of assets) await get(path);
  ok(`${routes.size} pages, canonical URLs, sitemap, links and ${assets.size} static references`);
  return assets;
}

async function checkInference(get, assets) {
  phase = 'model source';
  const source = await read('lib/separation/wasm.ts');
  const stage = await read('scripts/stage-inference.mjs');
  requireCheck(source.match(/const modelUrl\s*=\s*'([^']+)'/)?.[1] === model.url, 'wasm.ts: unapproved HTDemucs model URL or revision');
  requireCheck(source.match(/const digest\s*=\s*'([^']+)'/)?.[1] === model.sha256 && Number(source.match(/const bytes\s*=\s*(\d+)/)?.[1]) === model.bytes, 'wasm.ts: model digest or size mismatch');
  requireCheck(source.includes("new URL('/inference/', self.location.href)") && stage.includes("outfile: 'dist/inference/separate.js'") && stage.includes("new URL('../dist/inference/', import.meta.url)"), 'inference: staging and runtime paths disagree');
  const media = await json('scripts/media-runtime/manifest.json');
  requireCheck(media.basePath === '/__shipsite/media/' && Array.isArray(media.resources) && media.resources.length > 0, 'invalid optional media manifest');
  const seen = new Set();
  for (const entry of media.resources) {
    requireCheck(safePath(media.basePath + entry.path) && !seen.has(entry.path) && validHash(entry.sha256) && Number.isSafeInteger(entry.bytes) && entry.bytes > 0, 'invalid or duplicate optional media resource path');
    seen.add(entry.path);
  }
  // prepare-media-assets only stages Whisper for media-transcription imports.
  // This site's active separation worker instead fetches pinned HTDemucs.
  phase = 'inference worker';
  const worker = (await get('/inference/separate.js')).toString('utf8');
  for (const token of [model.url, model.sha256, String(model.bytes), '/inference/']) {
    requireCheck(worker.includes(token), '/inference/separate.js: model pin or WASM base path differs from source');
  }
  const modelUrls = worker.match(/https:\/\/huggingface\.co\/[^\s"'`]+\.onnx/g) ?? [];
  requireCheck(modelUrls.length > 0 && modelUrls.every(url => url === model.url), '/inference/separate.js: unexpected model path');
  for (const [file, hash] of Object.entries(runtime)) {
    phase = `inference ${file}`;
    requireCheck(stage.includes(`'${file}': '${hash}'`), `stage-inference.mjs: unexpected pin for ${file}`);
    requireCheck(digest(await get('/inference/' + file)) === hash, `/inference/${file}: SHA-256 mismatch`);
  }
  const scripts = [...assets].filter(path => path.startsWith('/_next/static/') && path.endsWith('.js'));
  let reference = false;
  for (const path of scripts) {
    const text = (await get(path)).toString('utf8');
    if (text.includes('/inference/separate.js')) reference = true;
    for (const match of text.matchAll(/['"`]([/]inference[/][^'"`\s]+)['"`]/g)) {
      requireCheck(['/inference/separate.js', ...Object.keys(runtime).map(name => '/inference/' + name)].includes(match[1]), `${locationLabel(path)}: unexpected inference resource path`);
    }
  }
  requireCheck(reference, 'exported client scripts do not reference /inference/separate.js');
  ok('HTDemucs revision, size and digest references; separation worker and pinned ONNX Runtime assets');
}

async function evidenceInput(path) {
  requireCheck(path, 'production requires fresh trusted runtime evidence; see --help');
  let text;
  if (path === '-') {
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      requireCheck(size <= 65536, 'evidence exceeds size limit');
      chunks.push(chunk);
    }
    text = Buffer.concat(chunks).toString('utf8');
  } else {
    const suffix = relative(root, path);
    requireCheck(resolve(path) === path && (suffix === '..' || suffix.startsWith('..' + sep)), 'evidence must be an absolute protected file outside the checkout or stdin');
    const info = await lstat(path);
    requireCheck(info.isFile() && info.size <= 65536, 'invalid evidence file');
    text = await readFile(path, 'utf8');
  }
  return JSON.parse(text);
}
function checkEvidence(e, scriptHash, distHash) {
  const nonce = process.env.SHIPSITE_PREFLIGHT_NONCE;
  const version = process.env.SHIPSITE_VERSION_ID;
  requireCheck(e && typeof e === 'object' && !Array.isArray(e), 'missing evidence object');
  requireCheck(identifier(nonce) && nonce.length >= 16 && e.nonce === nonce, 'missing or mismatched runtime challenge');
  requireCheck(Number.isSafeInteger(e.observedAt) && e.observedAt <= Date.now() && Date.now() - e.observedAt <= 60000, 'stale, missing or future observation');
  requireCheck(e.mainSha === baseline, 'remote main drift or missing baseline evidence');
  const c = e.candidate;
  requireCheck(c?.sealed === true && identifier(version) && c.versionId === version, 'candidate is not the current sealed runtime version');
  requireCheck(c.parentSha === baseline && typeof c.sourceSha === 'string' && /^[a-f0-9]{40}$/.test(c.sourceSha) && c.sourceSha !== baseline, 'candidate source is not a direct task commit on the pinned main');
  requireCheck(isDeepStrictEqual(c.addedFiles, [script]) && isDeepStrictEqual(c.modifiedFiles, []) && isDeepStrictEqual(c.deletedFiles, []) && c.scriptSha256 === scriptHash, 'candidate diff is not exclusively the approved preflight addition');
  requireCheck(validHash(c.distSha256) && (!distHash || c.distSha256 === distHash), 'sealed candidate export digest missing or different');
  requireCheck(c.previouslyReleased === false, 'release replay or unconfirmed release history');
  ok('remote main, sealed candidate source, allowed diff and release history');
  requireCheck(isDeepStrictEqual(e.target, production), 'intended production Worker, domain or D1 differs from approved target');
  requireCheck(isDeepStrictEqual(e.preview, preview) && e.preview.databaseId !== e.target.databaseId, 'preview target or physical D1 isolation mismatch');
  const live = e.live;
  requireCheck(live && Object.entries(production).every(([key, value]) => live[key] === value), 'live Worker, domain or approved production D1 mismatch');
  for (const key of ['accountId', 'workerId', 'deploymentId', 'versionId']) {
    const approved = e['approved' + key[0].toUpperCase() + key.slice(1)];
    requireCheck(identifier(approved) && live[key] === approved, `live ${key} changed or original identity missing`);
  }
  requireCheck(live.trafficPercent === 100, 'live deployment is missing or split across versions');
  requireCheck(validHash(e.approvedBindingsSha256) && e.approvedBindingsSha256 === live.bindingsSha256, 'live binding snapshot changed or unavailable');
  requireCheck(c.versionId !== live.versionId && c.versionId !== live.deploymentId, 'candidate replays the existing live deployment');
  requireCheck(Date.now() - e.observedAt <= 60000, 'observation expired during verification');
  ok('original account, Worker, deployment, version, binding snapshot and isolated D1 targets');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) { console.log(help); return; }
  const opts = options(args);
  phase = 'target configuration';
  requireCheck(opts.mode !== 'production' || opts.evidence, 'production requires --evidence FILE|-; no first-deploy fallback');
  wrangler(await read('wrangler.toml'));
  const site = await json('lib/site-config.json');
  requireCheck(site.domain === new URL(production.origin).hostname, 'lib/site-config.json: official domain differs from approved Worker');
  requireCheck(site.publicSalesAllowed === false && site.runtimeRequirements?.requiresBilling === false, 'site configuration no longer matches paused sales');
  requireCheck(site.language === 'en' && !site.locales?.length && Array.isArray(site.routes), 'unexpected site route or language contract');
  const routes = new Set();
  for (const route of site.routes) {
    requireCheck(safePath(route.path) && route.path.endsWith('/') && route.canonical === route.path && /^[a-z-]+$/.test(route.contentKey) && !routes.has(route.path), 'invalid, duplicate or foreign canonical route in site configuration');
    routes.add(route.path);
  }
  requireCheck(isDeepStrictEqual(routes, new Set(['/', '/pricing/', '/about/', '/terms/', '/privacy/', '/refund/', '/cookies/', '/contact/'])), 'site route set differs from the pinned English site');
  ok('approved Worker names, official and Link origins, explicit production DB and physical preview isolation');
  phase = 'export inventory';
  const directory = resolve(root, opts.dist ?? 'dist');
  const local = opts.url ? null : await exportFiles(directory);
  if (local) console.log(`EXPORT sha256=${local.sha256}`);
  const get = reader(opts, local, routes);
  const assets = await checkPages(site, routes, get, opts.mode);
  await checkInference(get, assets);
  if (opts.evidence) {
    phase = 'candidate integrity';
    const scriptHash = digest(await readFile(fileURLToPath(import.meta.url)));
    if (local) requireCheck((await exportFiles(directory)).sha256 === local.sha256, 'candidate export changed during inspection');
    phase = 'fresh runtime evidence';
    const evidence = await evidenceInput(opts.evidence);
    checkEvidence(evidence, scriptHash, local?.sha256);
  } else console.log('INFO preview only: remote state not attested; not a production gate');
  ok(`${opts.mode} read-only preflight complete`);
}

main().catch(error => {
  console.error(`FAIL ${phase}: ${error instanceof Diagnostic ? error.message : 'unreadable, malformed or unavailable input'}`);
  process.exitCode = phase === 'arguments' ? 2 : 1;
});
