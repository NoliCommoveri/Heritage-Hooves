#!/usr/bin/env node
//
// HORSE LAB — launcher. All this file does is start horse-lab.mts with the two Node flags it needs
// (type stripping, and the import hook in lab/ts-hook.mjs), so that running the lab is the same
// one-liner every other tool in this directory is:
//
//   node docs/analysis/horse-lab.mjs <command> [options]
//
// See docs/analysis/horse-lab.md for what it does in plain English, and the header of
// docs/analysis/horse-lab.mts for the full command list.

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

const result = spawnSync(
  process.execPath,
  ['--experimental-strip-types', '--no-warnings', '--import', join(here, 'lab', 'ts-hook.mjs'), join(here, 'horse-lab.mts'), ...process.argv.slice(2)],
  { stdio: 'inherit' }
);

process.exit(result.status ?? 1);
