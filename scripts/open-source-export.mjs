#!/usr/bin/env node
// Build the public copy of this repo and check it for personal data.
//
//   node scripts/open-source-export.mjs <empty-target-dir>
//
// - Exports the last commit only (git archive HEAD): uncommitted work never leaks.
// - No git history in the copy; the public repo starts from this folder.
// - Leaves out the owner's own pages, deployment notes and store metadata (EXCLUDE below).
// - Scans every exported text file with generic patterns plus a private word list kept
//   outside the repo (OPEN_SOURCE_PRIVATE_WORDS, default ~/.config/taskindex/private-words.txt:
//   one word per line, # for comments). The word list itself is never exported.
// Exit code 1 when anything is found; the copy stays for inspection.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EXCLUDE = [
  'private/',           // everything of the owner's that stays private: put new private files here
  'opengtd/',           // the iPhone app stays closed source (people get it from the App Store)
  'CLAUDE.md',          // the owner's working notes for AI agents; it has to sit in the root folder
  'src/web/brands.ts',  // brand logos shared with another of the owner's apps; unused here
];
const GENERIC = [
  // npm specs like server@14.0.3 have no letter TLD; test fixtures use a@b.com and example.* domains.
  [/[\w.+-]+@(?!example\.|b\.com\b|users\.noreply\.github\.com|anthropic\.com)[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}\b/g, 'email address'],
  [/\/Users\/[\w.-]+/g, 'absolute macOS home path'],
  // Escaped so this file does not match itself: the Google Drive folder prefix, the shared-drive folder name and the macOS cloud storage folder.
  [/Google\x44rive-|\u5171\u7528\u96f2\u7aef\u786c\u789f|Cloud\x53torage\//g, 'cloud drive path'],
  [/claude\.ai\/artifact\//g, 'private claude.ai link'],
  [/\bcommit [0-9a-f]{7,40}\b/g, 'commit id from private history'],
  // Written with an escape so this line does not match itself.
  [/omni[ -]?\x66ocus/gi, 'another product named'],
  [/`(?:opengtd\/|CLAUDE\.md)[^`]*`|(?<![\w/])private\/(?!tmp\b)[\w-]+/g, 'link to a left-out file'],
];

const target = process.argv[2];
if (!target) { console.error('usage: node scripts/open-source-export.mjs <empty-target-dir>'); process.exit(2); }
const out = path.resolve(target);
if (fs.existsSync(out) && fs.readdirSync(out).length) { console.error(`${out} is not empty`); process.exit(2); }
fs.mkdirSync(out, {recursive: true});

const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], {encoding: 'utf8'}).trim();
const head = execFileSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], {encoding: 'utf8'}).trim();
const tar = execFileSync('git', ['-C', repo, 'archive', '--format=tar', 'HEAD'], {maxBuffer: 1 << 30});
execFileSync('tar', ['-x', '-C', out], {input: tar});
for (const entry of EXCLUDE) fs.rmSync(path.join(out, entry), {recursive: true, force: true});

// The private wrangler.jsonc also has a one-off data transfer from an older Worker (migration v2).
// A new account has no such Worker, so that transfer would fail its first deploy: the public copy keeps v1 only.
const wranglerFile = path.join(out, 'wrangler.jsonc');
const wrangler = fs.readFileSync(wranglerFile, 'utf8');
const ownerMigration = /\n  \/\/ v1 is gtd-log's own history[\s\S]*?\n  "migrations": \[\n    \{ "tag": "v1", "new_sqlite_classes": \["UserLog"\] \},\n    \{ "tag": "v2", "transferred_classes": [^\n]*\n  \],/;
if (!ownerMigration.test(wrangler)) { console.error('wrangler.jsonc changed: update the public migration rewrite in scripts/open-source-export.mjs'); process.exit(2); }
const deadLink = ' See private/docs/open-source-config.md.';
if (!wrangler.includes(deadLink)) { console.error('wrangler.jsonc changed: update the public comment rewrite in scripts/open-source-export.mjs'); process.exit(2); }
fs.writeFileSync(wranglerFile, wrangler.replace(ownerMigration, '\n  "migrations": [\n    { "tag": "v1", "new_sqlite_classes": ["UserLog"] }\n  ],').replace(deadLink, ''));

// build:core feeds the closed iOS app; check:icons compares with a folder outside this repo.
const packageFile = path.join(out, 'package.json');
const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
for (const script of ['build:core', 'check:icons']) delete pkg.scripts[script];
fs.writeFileSync(packageFile, JSON.stringify(pkg, null, 2) + '\n');

// Docs are shared with the private repo, where these pointers are useful; the public copy rewrites them.
// - claude.ai mockup links open only for the owner;
// - commit ids point into history the public repo does not have;
// - links to left-out files (the iOS app, the owner's runbooks) would be dead.
const LEFT_OUT_DOCS = /`private\/docs\/[^`]*`/g;
const REWRITES = [
  [/，見 `private\/docs\/[^`]*`/g, ''],
  [/ \((?:see )?private\/docs\/[^)\n]*\)/g, ''],
  [/(?:示意圖(?:（[^）]*）)?\s?)?https:\/\/claude\.ai\/artifact\/[A-Za-z0-9]+/g, '示意圖'],
  [/[，,]\s?commit [0-9a-f]{7,40}(?:；[^）]*?[0-9a-f]{7,40})?/g, ''],
  [/（commit [0-9a-f]{7,40}）/g, ''],
  [/`private\/docs\/connect-ai\.md`/g, 'README.md 的 Remote MCP 一節'],
  [/`CLAUDE\.md`/g, 'README.md'],
  [LEFT_OUT_DOCS, 'iOS App 的文件（App 不開源）'],
  [/`opengtd\/[^`]*`/g, '不開源的 iOS App 程式'],
];
// Markdown only: test files may use these paths for real.
const REWRITES_MD = [
  [/`opengtd(?:UI)?Tests\/[^`]*`/g, 'iOS App 的測試（不開源）'],
  [/（需本機 8787(?: 與 `\/private\/tmp\/[^`]*`)?）/g, ''],
  [/截圖在 `\/private\/tmp\/[^`]*`。/g, ''],
  [/\bopengtd 的/g, 'TaskIndex 的'],
];
const rewriteDir = dir => {
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (name === 'node_modules') continue;
    if (fs.statSync(file).isDirectory()) { rewriteDir(file); continue; }
    if (!/\.(md|ts|mjs)$/.test(name) || file.endsWith(path.join('scripts', 'open-source-export.mjs'))) continue;
    const text = fs.readFileSync(file, 'utf8');
    const rules = name.endsWith('.md') ? [...REWRITES, ...REWRITES_MD] : REWRITES;
    const next = rules.reduce((acc, [pattern, replacement]) => acc.replace(pattern, replacement), text);
    if (next !== text) fs.writeFileSync(file, next);
  }
};
rewriteDir(out);

const wordsFile = process.env.OPEN_SOURCE_PRIVATE_WORDS ?? path.join(os.homedir(), '.config/taskindex/private-words.txt');
const words = fs.existsSync(wordsFile)
  ? fs.readFileSync(wordsFile, 'utf8').split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'))
  : [];

const SELF = path.join('scripts', 'open-source-export.mjs'); // its EXCLUDE list names the left-out files
// The owner's public tip links: meant to be seen, so the private word list skips them.
const PUBLIC_ON_PURPOSE = ['ko-fi.com/jacobhung', 'ko_fi: jacobhung'];
const findings = [];
const walk = dir => {
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    if (fs.statSync(file).isDirectory()) { walk(file); continue; }
    const buffer = fs.readFileSync(file);
    if (buffer.includes(0)) continue; // binary (images); check those by eye
    const rel = path.relative(out, file);
    buffer.toString('utf8').split('\n').forEach((line, index) => {
      for (const [pattern, label] of GENERIC) for (const match of line.matchAll(pattern)) if (!(rel === SELF && label === 'link to a left-out file')) findings.push(`${rel}:${index + 1}: ${label}: ${match[0]}`);
      // Package integrity hashes are random base64 and can spell a short private word by chance.
      const checked = PUBLIC_ON_PURPOSE.reduce((text, allowed) => text.split(allowed).join(''), line).replace(/sha(?:1|256|384|512)-[A-Za-z0-9+/=]+/g, '');
      for (const word of words) if (checked.includes(word)) findings.push(`${rel}:${index + 1}: private word: ${word}`);
    });
  }
};
walk(out);

const images = execFileSync('find', [out, '-type', 'f', '(', '-iname', '*.png', '-o', '-iname', '*.jpg', '-o', '-iname', '*.jpeg', ')'], {encoding: 'utf8'}).split('\n').filter(Boolean);
console.log(`Exported ${head} to ${out} (no git history; left out: ${EXCLUDE.join(', ')})`);
console.log(words.length ? `Private word list: ${words.length} words` : `WARNING no private word list at ${wordsFile}: only generic patterns were checked`);
if (images.length) console.log(`Check these ${images.length} images by eye: ${images.map(file => path.relative(out, file)).join(', ')}`);
if (findings.length) {
  console.log(`FAIL ${findings.length} findings:`);
  for (const finding of findings) console.log('  ' + finding);
  process.exit(1);
}
console.log('PASS no personal data found');
