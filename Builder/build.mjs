#!/usr/bin/env node
// Command-line export: the same compiler the editor uses, no browser required.
//
//   node Builder/build.mjs starter:landing dist/site        write a starter site to a folder
//   node Builder/build.mjs my-project.json dist/site        build a saved project file
//   node Builder/build.mjs my-project.json site.zip --zip   write a .zip archive instead

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { compile } from './core/compile.js';
import { lint, summarize } from './core/lint.js';
import { normalizeProject } from './core/schema.js';
import { buildStarter, STARTERS } from './core/presets.js';
import { dataUrlToBytes, zip } from './core/zip.js';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const [source, target = 'dist/site'] = args.filter((a) => !a.startsWith('--'));

if (!source || flags.has('--help')) {
  console.log(`Usage: node Builder/build.mjs <starter:id | project.json> [outDir | out.zip] [--zip] [--strict]\nStarters: ${STARTERS.map((s) => s.id).join(', ')}`);
  process.exit(source ? 0 : 1);
}

const project = normalizeProject(source.startsWith('starter:') ? buildStarter(source.slice(8)) : JSON.parse(readFileSync(resolve(source), 'utf8')));
const result = compile(project);
const issues = lint(project, { compileWarnings: result.warnings });
const counts = summarize(issues);

if (flags.has('--zip')) {
  const out = resolve(target);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, zip(result.files));
} else {
  const root = resolve(target);
  for (const file of result.files) {
    const dest = join(root, file.path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, file.type === 'asset' ? dataUrlToBytes(file.dataUrl) : file.text);
  }
}

console.log(`${project.name}: ${result.files.length} files -> ${target}  (${counts.error} errors, ${counts.warn} warnings, ${counts.info} notes)`);
for (const issue of issues.filter((i) => i.level !== 'info')) console.log(`  ${issue.level.toUpperCase()}  ${issue.scope}: ${issue.message}`);
if (flags.has('--strict') && counts.error + counts.warn > 0) process.exit(2);
