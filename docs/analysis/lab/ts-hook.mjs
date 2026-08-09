// Lets horse-lab.mts import the game's own TypeScript engines directly, with no build step and no
// dependencies. Two things are needed for that, and this file is one of them:
//
//   1. `node --experimental-strip-types` (passed by the horse-lab.mjs launcher) runs a .ts/.mts file
//      by erasing its type annotations. It never type-CHECKS - `npx tsc --noEmit` is still the only
//      thing that does that - it just deletes the types and runs the JavaScript underneath.
//   2. Node insists on a complete file specifier: `import ... from './rng.ts'`. The game's own
//      source writes `from '../../lib/rng'`, extensionless, the way TypeScript projects normally do.
//      The resolve hook below closes that gap by trying `<specifier>.ts` for any relative import that
//      has no extension, and only when such a file actually exists.
//
// Why go to this trouble at all, when every other tool in docs/analysis/ is a plain .mjs file that
// copies the game's constants into itself? Because those copies drift - breeding-lab.mjs's own
// header says so in capitals, and by 2026-08-09 its generation-count tables were stale against
// shipped code. This lab is meant to answer "what does the game do TODAY", so it imports the real
// engines and reads the real migrations instead of restating either.
//
// This file is analysis tooling. Nothing in src/ imports it, and the game never runs it.

import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(specifier, context, nextResolve) {
    const isRelative = specifier.startsWith('./') || specifier.startsWith('../');
    const hasExtension = /\.[a-zA-Z0-9]+$/.test(specifier);
    if (isRelative && !hasExtension && context.parentURL) {
      // .ts for the game's own source, .mts for this lab's own modules.
      for (const extension of ['.ts', '.mts']) {
        const candidate = new URL(`${specifier}${extension}`, context.parentURL);
        if (existsSync(fileURLToPath(candidate))) {
          return { url: candidate.href, format: 'module-typescript', shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});
