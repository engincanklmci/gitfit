#!/usr/bin/env node
/*
  gitfit — audit a GitHub profile the way a hiring manager reads it.

  Zero dependencies. Needs Node 18+ (global fetch). Reads the public GitHub REST
  API and prints a scored report with an ordered list of fixes.

    node gitfit.js <username> [--json] [--token <pat>] [--top <n>] [--quiet]

  Unauthenticated requests are limited to 60/hour per IP, which is enough for a
  handful of audits. Set GITHUB_TOKEN (or pass --token) for 5000/hour and for the
  pinned-repository check, which needs GraphQL.
*/

'use strict';

const API = 'https://api.github.com';
const VERSION = '1.1.0';
const UA = `gitfit/${VERSION} (https://github.com/engincanklmci/gitfit)`;

/* ---------------------------------------------------------------- args ---- */

function parseArgs(argv) {
  const out = { user: null, json: false, quiet: false, help: false, version: false, top: 6, token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') out.json = true;
    else if (a === '--quiet') out.quiet = true;
    else if (a === '--token') out.token = argv[++i] || '';
    else if (a === '--top') out.top = Math.max(1, parseInt(argv[++i], 10) || 6);
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--version' || a === '-V') out.version = true;
    else if (!a.startsWith('-') && !out.user) out.user = a;
    else fail(`unknown argument: ${a}`);
  }
  return out;
}

class GitfitError extends Error {
  constructor(msg, status) { super(msg); this.name = 'GitfitError'; this.status = status; }
}

function fail(msg) {
  process.stderr.write(`gitfit: ${msg}\n`);
  process.exit(2);
}

/* ---------------------------------------------------------------- http ---- */

async function github(path, opts) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': UA, 'X-GitHub-Api-Version': '2022-11-28' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let res;
  try {
    res = await fetch(`${API}${path}`, { headers });
  } catch (e) {
    throw new GitfitError(`network error calling ${path}: ${e.message}`);
  }
  const remaining = res.headers.get('x-ratelimit-remaining');
  if (res.status === 404) throw new GitfitError(`no such user or repository: ${path}`, 404);
  if (res.status === 401) throw new GitfitError('the token was rejected (401) — check it or drop it', 401);
  if (!res.ok) throw new GitfitError(`GitHub returned ${res.status} for ${path}${remaining === '0' ? ' (rate limit exhausted)' : ''}`);
  return { data: await res.json(), remaining: remaining === null ? null : Number(remaining) };
}

/* Requests that are allowed to miss: a 404 becomes a false answer, not a crash. */
async function maybe(path, opts) {
  try { await github(path, opts); return true; }
  catch (e) {
    if (e instanceof GitfitError && (e.status === 404 || e.status === 401)) return false;
    throw e;
  }
}

/* Fetch every public repository, oldest push first page by page. */
async function fetchRepos(user, opts) {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const { data } = await github(`/users/${user}/repos?per_page=100&page=${page}&sort=pushed&direction=desc`, opts);
    all.push(...data);
    if (data.length < 100) break;
  }
  return all;
}

/* Pinned repositories are only visible through GraphQL. Users and orgs are
   different root fields, so the query is picked from the account type. */
async function fetchPinned(profile, opts) {
  if (!opts.token) return null;
  const root = profile.type === 'Organization' ? 'organization' : 'user';
  const headers = {
    Accept: 'application/vnd.github+json', 'User-Agent': UA,
    Authorization: `Bearer ${opts.token}`, 'Content-Type': 'application/json',
  };
  const q = `query($login:String!){${root}(login:$login){pinnedItems(first:6){totalCount
    nodes{... on Repository{name description}}}}}`;
  let res;
  try {
    res = await fetch(`${API}/graphql`, { method: 'POST', headers, body: JSON.stringify({ query: q, variables: { login: profile.login } }) });
  } catch (e) {
    return null;
  }
  if (!res.ok) return null;
  const body = await res.json().catch(() => null);
  const items = body && body.data && body.data[root] && body.data[root].pinnedItems;
  return items ? items.nodes.filter(n => n && n.name) : null;
}

/* ------------------------------------------------------------- scoring ---- */

const WEIGHTS = {
  profileIdentity: 15,
  profileReadme: 10,
  descriptions: 20,
  topics: 15,
  readmes: 10,
  licenses: 5,
  hygiene: 5,
  freshness: 10,
  curation: 10,
};

const DAY = 86400000;

function audit(profile, repos, pinned, opts) {
  const showcase = repos.filter(r => !r.fork && !r.archived && r.name !== profile.login);
  const active = showcase.filter(r => r.pushed_at && Date.now() - new Date(r.pushed_at).getTime() < 365 * DAY);
  const withDesc = showcase.filter(r => (r.description || '').trim().length >= 20);
  const withTopics = showcase.filter(r => (r.topics || []).length > 0);
  const withLicense = showcase.filter(r => r.license);

  const checks = [];
  const add = (key, label, weight, got, want, fix) => {
    const ratio = want === 0 ? 1 : Math.min(1, got / want);
    const shown = Math.min(got, want);
    checks.push({ key, label, earned: +(weight * ratio).toFixed(1), weight, count: got, target: want,
      detail: `${shown}/${want}`, fix: ratio >= 1 ? null : fix });
  };

  const identity = ['name', 'bio', 'company', 'blog', 'location'].filter(k => (profile[k] || '').trim()).length;
  add('profileIdentity', 'profile fields filled', WEIGHTS.profileIdentity, identity, 5,
    'Fill Name, Bio, Company, Location and Blog on the profile page — a blank bio reads as abandoned.');

  add('profileReadme', 'profile README exists', WEIGHTS.profileReadme, profile.readme ? 1 : 0, 1,
    `Create a repository named "${profile.login}" — its README becomes the profile page itself.`);

  add('descriptions', 'showcase repos described', WEIGHTS.descriptions, withDesc.length, Math.min(showcase.length, 10),
    'Write a one-sentence description on every repo a visitor could open: what it is, and what makes it non-obvious.');

  add('topics', 'showcase repos tagged', WEIGHTS.topics, withTopics.length, targetCount(showcase),
    'Add 3-5 topics per repo. Topics are the only discovery surface GitHub gives a repository.');

  add('readmes', 'showcase repos have files', WEIGHTS.readmes, showcase.filter(r => r.size > 0 || r.pushed_at).length, Math.min(targetCount(showcase), 10),
    'A repository nobody can open and read is a liability. Either give it files or archive it.');

  add('licenses', 'showcase repos licensed', WEIGHTS.licenses, withLicense.length, Math.min(showcase.length, 10),
    'Add a LICENSE file. Without one, technically nobody may use the code — including you, at work.');

  const junk = repos.filter(r => r.fork || r.archived).length;
  const junkRatio = repos.length ? junk / repos.length : 0;
  const curated = Math.max(0, Math.min(1, (0.5 - junkRatio) / 0.5));
  checks.push({
    key: 'hygiene', label: 'grid stays curated', weight: WEIGHTS.hygiene, earned: +(WEIGHTS.hygiene * curated).toFixed(1),
    detail: `${Math.round((1 - junkRatio) * 100)}% live`,
    fix: curated >= 1 ? null : `${junk} of ${repos.length} entries are forks or archived. Archive the rest — a grid full of dead links reads as hoarding.`,
  });

  add('freshness', 'pushed in the last year', WEIGHTS.freshness, Math.min(active.length, 4), 4,
    'A profile with no push in a year reads as inactive. Keep one small thing alive.');

  const pinCount = pinned ? pinned.length : 0;
  checks.push({
    key: 'curation', label: 'pinned repositories', weight: WEIGHTS.curation,
    earned: pinned ? +(WEIGHTS.curation * Math.min(1, pinCount / 6)).toFixed(1) : 0,
    detail: pinned ? `${pinCount}/6` : 'unknown',
    fix: !pinned
      ? 'Run with a token to read pins. Then pin exactly six repositories — that is the first thing anyone sees.'
      : (pinCount < 6 ? 'Pin six repositories: one game, one full-stack product, one tool, three supporting.' : null),
  });

  const score = Math.round(checks.reduce((s, c) => s + c.earned, 0));
  const fixes = checks.filter(c => c.fix).map(c => ({ label: c.label, text: c.fix, impact: +(c.weight - c.earned).toFixed(1) }))
    .sort((a, b) => b.impact - a.impact);

  return { showcase, active, checks, score, fixes, total: repos.length };
}

function targetCount(list) { return Math.max(1, Math.min(list.length, 10)); }

/* -------------------------------------------------------------- report ---- */

const C = process.stdout.isTTY ? {
  b: '\x1b[1m', dim: '\x1b[2m', green: '\x1b[32m', amber: '\x1b[33m', red: '\x1b[31m', cyan: '\x1b[36m', off: '\x1b[0m',
} : new Proxy({}, { get: () => '' });

function bar(ratio) {
  const n = Math.round(ratio * 10);
  const color = ratio >= 0.85 ? C.green : ratio >= 0.5 ? C.amber : C.red;
  return color + '█'.repeat(n) + C.off + C.dim + '░'.repeat(10 - n) + C.off;
}

function verdict(score) {
  if (score >= 90) return [C.green + 'showcase-ready' + C.off, 'nothing important left to do'];
  if (score >= 70) return [C.green + 'solid' + C.off, 'a recruiter sees a real engineer here'];
  if (score >= 50) return [C.amber + 'readable but thin' + C.off, 'the work exists, the packaging does not'];
  return [C.red + 'invisible' + C.off, 'a visitor learns almost nothing from this page'];
}

function print(profile, pinned, result, opts) {
  const [vlabel, vtext] = verdict(result.score);
  const lines = [];
  lines.push(`${C.b}${profile.login}${C.off} ${C.dim}(${profile.type || 'User'})${C.off} — ${vlabel} ${C.dim}${vtext}${C.off}`);
  if (profile.name) lines.push(`${C.dim}  ${profile.name}${profile.title ? ' · ' + profile.title : ''}${C.off}`);
  lines.push(`${C.dim}  ${profile.public_repos} repos · ${profile.followers} followers · ${result.showcase.length} non-fork non-archived${C.off}`);
  lines.push('');
  lines.push(`${C.b}score${C.off}  ${bar(result.score / 100)}  ${C.b}${result.score}${C.off}/100`);
  lines.push('');
  lines.push(`${C.b}checks${C.off}`);
  for (const c of result.checks) {
    const ratio = c.weight ? c.earned / c.weight : 1;
    lines.push(`  ${bar(ratio)} ${pad(c.label, 28)} ${c.detail.padStart(7)} ${C.dim}/${c.weight}p${C.off}`);
  }
  if (result.fixes.length) {
    lines.push('');
    lines.push(`${C.b}fixes, highest impact first${C.off}`);
    result.fixes.forEach((f, i) => lines.push(`  ${String(i + 1).padStart(2)}. ${f.text} ${C.dim}(+${f.impact}p · ${f.label})${C.off}`));
  }
  if (pinned && pinned.length) {
    lines.push('');
    lines.push(`${C.b}pinned${C.off} ${C.dim}(the first thing a visitor reads)${C.off}`);
    pinned.forEach(p => lines.push(`  ${C.cyan}★${C.off} ${pad(p.name, 26)} ${C.dim}${(p.description || '').slice(0, 70)}${C.off}`));
  }
  const weak = result.showcase
    .filter(r => !(r.description || '').trim() || !(r.topics || []).length)
    .sort((a, b) => b.stargazers_count - a.stargazers_count || new Date(b.pushed_at) - new Date(a.pushed_at))
    .slice(0, opts.top);
  if (weak.length) {
    lines.push('');
    lines.push(`${C.b}weakest showcase repos${C.off} ${C.dim}(missing description or topics)${C.off}`);
    weak.forEach(r => lines.push(`  ${pad(r.name, 26)} ${C.dim}${(r.topics || []).length} topics · ${r.stargazers_count}★ · ${age(r.pushed_at)}${C.off}`));
  }
  lines.push('');
  lines.push(`${C.dim}https://github.com/${profile.login}${C.off}`);
  process.stdout.write(lines.join('\n') + '\n');
}

function pad(s, n) { return s.length > n - 1 ? s.slice(0, n - 2) + '…' : s.padEnd(n); }
function age(iso) {
  if (!iso) return 'never pushed';
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / DAY);
  return d === 0 ? 'today' : d === 1 ? '1 day ago' : d < 30 ? `${d} days ago` : d < 365 ? `${Math.floor(d / 30)} mo ago` : `${Math.floor(d / 365)} yr ago`;
}

/* ---------------------------------------------------------------- main ---- */

const HELP = `gitfit — audit a GitHub profile the way a hiring manager reads it

usage: node gitfit.js <username> [options]

  --json          emit machine-readable results instead of the report
  --token <pat>   GitHub token (or set GITHUB_TOKEN); unlocks the pin check
  --top <n>       how many weak repositories to list (default 6)
  --quiet         only the score and the fixes
  -h, --help      this text
  -V, --version   print the version

exit codes: 0 = score >= 70, 1 = below 70, 2 = could not run`;

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.version) { process.stdout.write(`gitfit ${VERSION}\n`); process.exit(0); }
  if (opts.help || !opts.user) { process.stdout.write(HELP + '\n'); process.exit(opts.help ? 0 : 2); }

  const { data: profile } = await github(`/users/${opts.user}`, opts);
  profile.readme = await maybe(`/repos/${profile.login}/${profile.login}/readme`, opts);
  const repos = await fetchRepos(opts.user, opts);
  const pinned = await fetchPinned(profile, opts);
  const result = audit(profile, repos, pinned, opts);

  if (opts.json) {
    process.stdout.write(JSON.stringify({
      user: profile.login, score: result.score, checks: result.checks, fixes: result.fixes,
      pinned: pinned || null, repos: result.total, showcase: result.showcase.length,
      generated: new Date().toISOString(),
    }, null, 2) + '\n');
    process.exit(result.score >= 70 ? 0 : 1);
  }

  if (opts.quiet) {
    process.stdout.write(`${profile.login}: ${result.score}/100\n`);
    result.fixes.slice(0, 3).forEach(f => process.stdout.write(`  +${f.impact}p ${f.text}\n`));
    process.exit(result.score >= 70 ? 0 : 1);
  }

  print(profile, pinned, result, opts);
  process.exit(result.score >= 70 ? 0 : 1);
}

main().catch(e => fail(e && e.message ? e.message : String(e)));
