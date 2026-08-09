// HORSE LAB — one bench for the four systems a horse is made of: CONFORMATION, ABILITY, COLOUR and
// SHOWING. Run it with the launcher next door, which supplies the Node flags:
//
//   node docs/analysis/horse-lab.mjs <command> [options]
//
// ===========================================================================================
//  WHAT MAKES THIS DIFFERENT FROM THE OTHER TOOLS IN THIS DIRECTORY
//
//  breeding-lab.mjs, ability-lab.mjs, population-sim.mjs and stable-timeline.mjs are benches for
//  systems that had NOT been built when they were written. Each carries its own copy of the game's
//  constants and its own copy of the game's formulas, and each says in its own header that the copy
//  can drift. By 2026-08-09 breeding-lab.mjs's generation tables were stale against shipped code.
//
//  This lab copies nothing. It imports the real engines out of src/ and it builds a real database
//  out of migrations/. When a migration retunes a breed or /admin/config changes a number, this tool
//  changes with it, with no edit here. It is a bench for the game AS BUILT - the baseline - and the
//  --set flag is how you ask what would happen if a number were different.
//
//  What that costs: this file and lab/*.mts are TypeScript, run through Node's type stripper, and
//  are not checked by `npx tsc --noEmit` (tsconfig covers src and test only - see lab/world.mts's
//  header for why). They are analysis tooling. Nothing in src/ imports them and the game never runs
//  them.
// ===========================================================================================
//
// COMMANDS
//   world                             The tunables, breeds, disciplines and judges this lab reads.
//             [--grep <pattern>]      Filter the config listing.
//   breeds    [--breed <code>]        Each breed's standard, ability window and discipline aptitudes.
//
//   new       --breed <code> [--horses 8] [--band low|mid|high]
//                                     Mint a founding barn into the state file. Wipes what was there.
//   list                              One line per horse in the state file.
//   show      <id> [<id>...]          Full card: conformation, ability, colour, and the genes under
//                                     each - what a player sees, then what is true.
//   breed     <a> to <b> [--foals 4] [--care]
//                                     Roll foals through the real conception path. They join the barn.
//   geld      <id>                    Turn a stallion into a gelding (for the show-noise relief).
//
//   sweep     [--breed all|<code>] [--n 400] [--band low|mid|high]
//                                     Mint and characterise: conformation words, ability against the
//                                     breed ceiling, colour. The baseline picture of founding stock.
//   colours   [--breed all|<code>] [--n 2000]
//                                     Colour and pattern census in detail.
//   class     <conformation:CODE | discipline:CODE | ability:TRAIT>
//             [--n 8] [--band] [--repeat 200] [--care 1.0] [--use-barn]
//             [--training <level>] [--field-training <level>] [--trainee <merit rank>]
//                                     Judge a class through the real scorer. Reports who wins, how
//                                     often the best horse actually does, and what each rung of the
//                                     training ladder is worth against THIS field.
//   training  [--breed QH] [--discipline <code>] [--n 8] [--repeat 200]
//             [--field-training <level>] [--trainee <rank>]
//                                     Both training ladders against the fields they compete in, one
//                                     row per class. Slice 0027 decision 5 and §10.2/§11.2.
//   noise     [--n 400] [--band]      Every discipline's measured population spread against the
//                                     noise SD it carries. Slice 0027 §11.3.
//   programme [--breed <code>] [--gens 6] [--runs 60] [--foals 4] [--barn 6] [--care]
//             [--select conformation|ability|both]
//                                     Breed a line forward N generations and watch it climb.
//
//   compare   <command> [args]  --set <key>=<value> [--set ...]
//                                     Runs the command twice - once against the world as built, once
//                                     with the overrides - and prints both sets of numbers side by
//                                     side. This is the "my idea vs today" command.
//   reset                             Delete the state file.
//
// GLOBAL OPTIONS
//   --set <key>=<value>   Change one number for this run. The value is parsed as JSON when it can
//                         be, so lists and objects work too. Every override is echoed in the run
//                         header, and `compare` uses the same flag. Four namespaces:
//
//                           show_noise_sd=8                          config.values (the default)
//                           quality_bands.mid.ability_one_chance=0.6  a path into a config blob
//                           flags.show_auto_create_enabled=true       config.flags
//                           disciplines.barrels.default_noise_sd=1    the disciplines table
//                           breeds.QH.ability.speed.ceiling=98        that breed's ability window
//                           breeds.QH.ideal.shoulder_angle.target=66  that breed's standard
//                           breeds.QH.aptitude.barrels=1.10           that breed's aptitude
//                           training_tracks.groundwork.factors=[...]  a training ladder (see below)
//
//                         The first three are things the operator can already change at
//                         /admin/config. The breed and discipline ones are table columns, so trying
//                         one here is asking "is this migration worth writing".
//   --seed <n>            Base seed. Same seed, same numbers, always (CLAUDE.md §5.2).
//   --day <n>             The game day everything is read at. Default 3600 (game year 10).
//   --state <path>        Use a different state file, so two barns can sit side by side.
//
// TRAINING IS NOW REAL (migrations 0197-0201, landed 2026-08-09). docs/analysis/lab/training.mts
// still carries a copy of slice 0027 §2.2's proposed blob, but ensureTrainingTracks only injects it
// when config has no `training_tracks` row of its own - against the shipped migrations that is
// never, so every run header's silence on the point (no "proposed" warning) is itself the proof a
// training number below is a measurement of the real game, not a proposal. The scaffold is inert
// rather than deleted (see that file's header for why it was left rather than pulled), but nothing
// here needs editing for it to read correctly.
//
// WHAT THIS TOOL CANNOT CHANGE. --set reaches live config, which is most of the tuning surface but
// not all of it. These are structural, in code, and changing them means editing src/ and running the
// test suite: the 25-rung allele ladder and its 4-point spacing (loci.ts), the 6-rung breed-type
// reach (typeGene.ts REACH_RUNGS), conformation showing the WORSE of its two alleles, ability being
// the MEAN of four alleles across two loci, and the ratchet firing once per foal at conception. If
// an idea needs one of those moved, say so and it becomes a code change with a slice behind it.

import { argv } from 'node:process';
import { readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

import { deriveSeed } from '../../src/lib/rng';
import { CONFORMATION_TRAITS, ABILITY_TRAITS } from '../../src/engines/conformation/traits';
import { nearestRung, RUNG_COUNT, REACH_RUNGS } from '../../src/engines/conformation/typeGene';
import { CONFORMATION_LABEL_TEXT, type ConformationLabel } from '../../src/engines/conformation/labels';
import type { TraitCode } from '../../src/engines/genetics/polygenic';
import { loadWorld, requireBreed, requireDiscipline, breedsInPlay, REPO_ROOT, UNREAD_CONFIG_KEYS, type World, type LabBreed } from './lab/world.mts';
import { mintFounding, breedFoals, conformationOf, abilityOf, colourOf, ageYears, ageGameDays, type LabHorse } from './lab/horses.mts';
import { buildClass, judgeClass, eligibleForClass, type ClassKind, type LabClass } from './lab/shows.mts';
import {
  trainingProgrammeForClass,
  trainingFactorFor,
  trainingWordFor,
  trackOf,
  trackConfig,
  topLevel,
  parseTrainingLevel,
  marketFactorFor,
} from './lab/training.mts';
import { heading, subheading, table, num, pct, stats, bar, pad } from './lab/format.mts';

// ===========================================================================================
// Options
// ===========================================================================================

const BOOLEAN_FLAGS = new Set(['care', 'unshown', 'use-barn', 'help']);

interface Options {
  command: string;
  positional: string[];
  flags: Record<string, string>;
  set: string[];
}

function parseArgs(args: string[]): Options {
  const positional: string[] = [];
  const flags: Record<string, string> = {};
  const set: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const body = arg.slice(2);
    const eq = body.indexOf('=');
    const key = eq === -1 ? body : body.slice(0, eq);
    let value = eq === -1 ? undefined : body.slice(eq + 1);
    if (value === undefined) {
      const next = args[i + 1];
      if (!BOOLEAN_FLAGS.has(key) && next !== undefined && !next.startsWith('--')) {
        value = next;
        i++;
      } else {
        value = 'true';
      }
    }
    if (key === 'set') set.push(value);
    else flags[key] = value;
  }

  return { command: positional.shift() ?? 'help', positional, flags, set };
}

function flagNumber(options: Options, key: string, fallback: number): number {
  const raw = options.flags[key];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`--${key} needs a number, got "${raw}"`);
  return value;
}

function flagBool(options: Options, key: string): boolean {
  return options.flags[key] === 'true';
}

const DEFAULT_SEED = 20260809;
const DEFAULT_GAME_DAY = 3600; // game year 10 - old enough that every horse in a bench barn is adult

// ===========================================================================================
// State - the barn `new`/`breed` build up, so a session can look at one horse across commands
// ===========================================================================================

interface LabState {
  seed: number;
  gameDay: number;
  band: string;
  breedCode: string;
  nextId: number;
  horses: LabHorse[];
}

function statePath(options: Options): string {
  return options.flags.state ?? join(REPO_ROOT, 'docs', 'analysis', '.horse-lab-state.json');
}

function loadState(options: Options): LabState {
  const path = statePath(options);
  if (!existsSync(path)) {
    throw new Error(`no barn yet - run "new --breed QH" first (state file: ${path})`);
  }
  return JSON.parse(readFileSync(path, 'utf8')) as LabState;
}

function saveState(options: Options, state: LabState): void {
  writeFileSync(statePath(options), `${JSON.stringify(state, null, 1)}\n`);
}

// ===========================================================================================
// Metrics - what `compare` puts side by side. A command that answers a distributional question
// returns one of these; a command that prints a single horse's card returns null.
// ===========================================================================================

interface Metrics {
  title: string;
  /** Ordered. A key ending in '%' is printed as a percentage of 1.0. */
  values: Map<string, number>;
}

function metric(values: Map<string, number>, key: string, value: number): void {
  values.set(key, value);
}

// ===========================================================================================
// Shared helpers
// ===========================================================================================

function runHeader(world: World, options: Options): string {
  const lines = [`world: migrations applied, ${String(world.breeds.length)} breeds (${String(breedsInPlay(world).length)} in play), config as seeded`];
  if (world.overrides.length > 0) {
    lines.push('overrides:');
    for (const o of world.overrides) {
      lines.push(`  ${o.path}: ${JSON.stringify(o.from)} -> ${JSON.stringify(o.to)}`);
      if (UNREAD_CONFIG_KEYS[o.path]) lines.push(`    !! ${o.path} IS NOT READ BY THE GAME: ${UNREAD_CONFIG_KEYS[o.path]}`);
    }
  }
  if (world.trainingTracksAreProposed) {
    lines.push('training: slice 0027 is NOT BUILT - training_tracks comes from the lab\'s copy of §2.2, not a migration.');
  }
  lines.push(`seed: ${String(flagNumber(options, 'seed', DEFAULT_SEED))}   game day: ${String(flagNumber(options, 'day', DEFAULT_GAME_DAY))}`);
  return lines.join('\n');
}

/** Φ(z), for the head-to-head figure - the one training number that depends on nothing but the
 * factor and the noise SD, so it survives any retune of the genetics (slice 0027 §10.2). */
function normalCdf(z: number): number {
  // Abramowitz & Stegun 7.1.26 on erf, which is plenty for a printed percentage.
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

/** Every conformation trait of every horse, as one flat list of per-trait judge scores - the number
 * the Poor..Outstanding word is banded off. */
function conformationScores(world: World, horses: LabHorse[]): number[] {
  const out: number[] = [];
  for (const horse of horses) for (const row of conformationOf(world, horse)) out.push(row.traitScore);
  return out;
}

function labelShare(world: World, horses: LabHorse[]): Record<ConformationLabel, number> {
  const counts = { unknown: 0, poor: 0, weak: 0, acceptable: 0, good: 0, outstanding: 0 } as Record<ConformationLabel, number>;
  let total = 0;
  for (const horse of horses) {
    for (const row of conformationOf(world, horse)) {
      counts[row.label]++;
      total++;
    }
  }
  for (const key of Object.keys(counts) as ConformationLabel[]) counts[key] = total > 0 ? counts[key] / total : 0;
  return counts;
}

function breedsFor(world: World, options: Options): LabBreed[] {
  const code = options.flags.breed;
  if (code === undefined || code === 'all') return breedsInPlay(world);
  return [requireBreed(world, code)];
}

function mintBarn(world: World, breed: LabBreed, count: number, band: string, seed: number, gameDay: number, owner = 'player', firstId = 1): LabHorse[] {
  return mintFounding({ world, breed, count, band, seed, gameDay, firstId, owner });
}

// ===========================================================================================
// world - what the lab is reading
// ===========================================================================================

function cmdWorld(world: World, options: Options): null {
  const pattern = options.flags.grep;
  const regex = pattern ? new RegExp(pattern, 'i') : null;

  console.log(heading('Live tunables'));
  console.log('Everything here is config.values - editable at /admin/config with no deploy, and');
  console.log('settable for one lab run with --set <key>=<value>.\n');

  const keys = Object.keys(world.values).sort().filter((k) => !regex || regex.test(k));
  const rows = keys.map((key) => {
    const value = JSON.stringify(world.values[key]);
    const note = UNREAD_CONFIG_KEYS[key]
      ? 'NOT READ BY THE GAME'
      : key === 'training_tracks' && world.trainingTracksAreProposed
        ? 'LAB ONLY - not seeded yet'
        : '';
    return [key, value.length > 60 ? `${value.slice(0, 57)}...` : value, note];
  });
  console.log(table([{ header: 'key', width: 42 }, { header: 'value', width: 62 }, { header: '', width: 20 }], rows));

  console.log(subheading('Keys that exist but nothing reads'));
  for (const [key, why] of Object.entries(UNREAD_CONFIG_KEYS)) {
    console.log(`  ${key}\n    ${why}\n`);
  }

  console.log(subheading('Judges'));
  console.log(
    table(
      [{ header: 'kind', width: 14 }, { header: 'name', width: 12 }, { header: 'weights', width: 80 }],
      world.judges.map((j) => [j.kind, j.name, j.kind === 'conformation' ? j.traitWeightsJson : (j.abilityWeightsJson ?? '')])
    )
  );

  console.log(subheading('Disciplines'));
  console.log(
    table(
      [{ header: 'code', width: 12 }, { header: 'name', width: 18 }, { header: 'min age', width: 8, align: 'right' }, { header: 'noise sd', width: 9, align: 'right' }, { header: 'weights', width: 70 }],
      world.disciplines.map((d) => [d.code, d.name, d.minAgeGameDays, d.defaultNoiseSd, d.abilityWeightsJson])
    )
  );

  console.log(subheading('Training tracks (slice 0027)'));
  if (world.trainingTracksAreProposed) {
    console.log('  NOT SEEDED BY ANY MIGRATION YET. These are slice 0027 §2.2\'s proposed defaults, carried in');
    console.log('  docs/analysis/lab/training.mts and injected into config for the lab only. Migration 0197 is');
    console.log('  what makes them real; on the day it lands this listing switches to the seeded row with no edit.');
  }
  const trainingRows: (string | number)[][] = [];
  for (const track of ['groundwork', 'in_saddle'] as const) {
    const cfg = trackConfig(world.values, track);
    for (let level = 0; level < cfg.factors.length; level++) {
      const code = track === 'groundwork' ? 'groundwork' : 'saddle:dressage'; // any saddle code resolves to the same track
      trainingRows.push([track, level, trainingWordFor(code, level, world.values), num(trainingFactorFor(code, level, world.values), 3), num(marketFactorFor(code, level, world.values), 2), level === cfg.npc_level ? 'the NPC field sits here' : '']);
    }
  }
  console.log(
    table(
      [{ header: 'track', width: 11 }, { header: 'level', width: 5, align: 'right' }, { header: 'word', width: 13 }, { header: 'show x', width: 7, align: 'right' }, { header: 'market x', width: 8, align: 'right' }, { header: '', width: 26 }],
      trainingRows
    )
  );
  console.log('  Only "show x" and npc_level change who wins a class, and those are the two the lab measures');
  console.log('  (`training`, and the ladder block in `class`). market_factors, the programme cost/length/session');
  console.log('  numbers and the workload weights are carried so --set reaches them, and are NOT measured here:');
  console.log('  the lab simulates no money, no turns, no tick, no appraisal and no incidents.');

  console.log(subheading('Structural constants (code, not config - --set cannot reach these)'));
  console.log(`  allele ladder: ${String(RUNG_COUNT)} rungs, 4 points apart, values 2..98`);
  console.log(`  breed-type reach: ${String(REACH_RUNGS)} rungs (${String(REACH_RUNGS * 4)} points) either side of a breed's standard`);
  console.log('  conformation shows the WORSE of its two alleles; ability is the MEAN of four across two loci');
  return null;
}

// ===========================================================================================
// breeds
// ===========================================================================================

function cmdBreeds(world: World, options: Options): null {
  for (const breed of breedsFor(world, options)) {
    console.log(heading(`${breed.name} (${breed.code})${breed.enabled ? '' : '  [not in play]'}`));

    if (breed.ideal) {
      const rows = CONFORMATION_TRAITS.filter((t) => breed.ideal![t]).map((trait) => {
        const ideal = breed.ideal![trait]!;
        const targetRung = nearestRung(ideal.target);
        return [trait, ideal.target, targetRung, ideal.weight, `${String(Math.max(2, (targetRung - REACH_RUNGS) * 4 + 2))}..${String(Math.min(98, (targetRung + REACH_RUNGS) * 4 + 2))}`];
      });
      console.log(subheading('Conformation standard'));
      console.log(
        table(
          [{ header: 'trait', width: 16 }, { header: 'target', width: 7, align: 'right' }, { header: 'rung', width: 5, align: 'right' }, { header: 'weight', width: 7, align: 'right' }, { header: 'alleles possible', width: 18 }],
          rows
        )
      );
    } else {
      console.log('\n  No ideal vector - this breed generates but is never judged on conformation.');
    }

    console.log(subheading('Ability windows'));
    const abilityRows = ABILITY_TRAITS.map((trait) => {
      const window = breed.abilityRanges[trait];
      if (!window) return [trait, '-', '-', '-', ''];
      return [trait, window.floor, window.ceiling, window.ceiling - window.floor, breed.ratchetTraits.includes(trait) ? 'ratchet-eligible' : 'fixed forever'];
    });
    console.log(
      table(
        [{ header: 'trait', width: 16 }, { header: 'floor', width: 6, align: 'right' }, { header: 'ceiling', width: 8, align: 'right' }, { header: 'span', width: 6, align: 'right' }, { header: '', width: 20 }],
        abilityRows
      )
    );
    console.log('  Only the top three traits by ceiling can ever be improved by breeding (slice 0029 §2.5).');

    const aptitudes = Object.entries(breed.aptitudes);
    if (aptitudes.length > 0) {
      console.log(subheading('Discipline aptitudes (multiplies a discipline score)'));
      console.log(aptitudes.map(([code, value]) => `  ${pad(code, 14)}${num(value, 2)}`).join('\n'));
    }
  }
  return null;
}

// ===========================================================================================
// new / list / show / breed / geld - the hands-on barn
// ===========================================================================================

function cmdNew(world: World, options: Options): null {
  const breed = requireBreed(world, options.flags.breed ?? 'QH');
  const count = flagNumber(options, 'horses', 8);
  const band = options.flags.band ?? world.values.founding_quality_band;
  const seed = flagNumber(options, 'seed', DEFAULT_SEED);
  const gameDay = flagNumber(options, 'day', DEFAULT_GAME_DAY);

  const horses = mintBarn(world, breed, count, band, seed, gameDay);
  saveState(options, { seed, gameDay, band, breedCode: breed.code, nextId: count + 1, horses });

  console.log(runHeader(world, options));
  console.log(heading(`Minted ${String(count)} ${breed.name} founding horses at band "${band}"`));
  printBarn(world, horses, gameDay);
  console.log('\nNext: "show 1 2", or "breed 1 to 2 --foals 4".');
  return null;
}

function printBarn(world: World, horses: LabHorse[], gameDay: number): void {
  const rows = horses.map((horse) => {
    const conf = conformationOf(world, horse);
    const abil = abilityOf(world, horse, gameDay);
    const best = [...abil].sort((a, b) => b.expressed - a.expressed)[0];
    const colour = colourOf(world, horse, gameDay);
    return [
      horse.id,
      horse.sex,
      `g${String(horse.generation)}`,
      num(ageYears(world, horse, gameDay), 1),
      num(conf.reduce((a, r) => a + r.traitScore, 0) / Math.max(1, conf.length), 1),
      conf.filter((r) => r.label === 'outstanding').length,
      `${best.code} ${String(best.expressed)}`,
      colour.visibleColour + (colour.patterns.length > 0 ? ` +${colour.patterns.join('/')}` : ''),
    ];
  });
  console.log(
    table(
      [
        { header: 'id', width: 4, align: 'right' },
        { header: 'sex', width: 9 },
        { header: 'gen', width: 4 },
        { header: 'age', width: 5, align: 'right' },
        { header: 'conf', width: 6, align: 'right' },
        { header: 'outst', width: 6, align: 'right' },
        { header: 'best ability', width: 18 },
        { header: 'colour', width: 34 },
      ],
      rows
    )
  );
  console.log('  conf = mean judge score across the five conformation traits (0-100). outst = traits at Outstanding.');
}

function cmdList(world: World, options: Options): null {
  const state = loadState(options);
  console.log(heading(`Barn: ${String(state.horses.length)} horses, ${state.breedCode}, band "${state.band}"`));
  printBarn(world, state.horses, state.gameDay);
  return null;
}

function cmdShow(world: World, options: Options): null {
  const state = loadState(options);
  const ids = options.positional.map(Number);
  if (ids.length === 0) throw new Error('show needs at least one horse id');

  for (const id of ids) {
    const horse = state.horses.find((h) => h.id === id);
    if (!horse) throw new Error(`no horse ${String(id)} in the barn`);
    const breed = world.breedByCode.get(horse.breedCode)!;
    const gameDay = state.gameDay;

    console.log(heading(`#${String(horse.id)} ${horse.name} - ${horse.sex}, ${num(ageYears(world, horse, gameDay), 1)} years, ${breed.name}`));
    const parents = horse.sireId ? `sire #${String(horse.sireId)} x dam #${String(horse.damId)}, COI ${pct(horse.coi, 2)}` : 'founding stock';
    console.log(`  generation ${String(horse.generation)}, ${parents}`);
    if (horse.specialists.conformation || horse.specialists.ability) {
      console.log(`  founding specialists: conformation ${horse.specialists.conformation ?? '-'}, ability ${horse.specialists.ability ?? '-'}`);
    }
    if (horse.prenatalCare !== null) console.log(`  mare prenatal care on this foal's covering: ${horse.prenatalCare ? 'BOUGHT' : 'not bought'}`);

    console.log(subheading('Conformation - the word a player sees, then the genes under it'));
    console.log(
      table(
        [
          { header: 'trait', width: 16 },
          { header: 'word', width: 12 },
          { header: 'shown', width: 6, align: 'right' },
          { header: 'target', width: 7, align: 'right' },
          { header: 'score', width: 6, align: 'right' },
          { header: 'alleles (rungs off standard)', width: 30 },
        ],
        conformationOf(world, horse).map((row) => [
          row.code,
          row.labelText,
          row.expressed,
          row.target,
          num(row.traitScore, 1),
          `${String(row.alleleRungs[0] * 4 + 2)}/${String(row.alleleRungs[1] * 4 + 2)}  (${String(row.distanceRungs[0])} and ${String(row.distanceRungs[1])} off)`,
        ])
      )
    );
    console.log('  "shown" is the WORSE of the two alleles plus the polygenic tie-breaker and birth noise.');
    console.log('  A horse is only as good as its worse allele - that is the fault-dominant rule (slice 0028 §2.3).');

    console.log(subheading('Ability - never displayed as a number in the game, only as a word after a test'));
    console.log(
      table(
        [
          { header: 'trait', width: 16 },
          { header: 'word', width: 12 },
          { header: 'value', width: 6, align: 'right' },
          { header: 'breed window', width: 14 },
          { header: 'below ceiling', width: 13, align: 'right' },
          { header: 'four alleles', width: 22 },
          { header: '', width: 18 },
        ],
        abilityOf(world, horse, gameDay).map((row) => [
          row.code,
          row.labelText,
          row.expressed,
          row.window ? `${String(row.window.floor)}..${String(row.window.ceiling)}` : '-',
          row.belowCeiling === null ? '-' : num(row.belowCeiling, 0),
          row.alleleValues.join('/'),
          row.ratchetEligible ? 'can improve' : 'fixed for the breed',
        ])
      )
    );

    const colour = colourOf(world, horse, gameDay);
    console.log(subheading('Colour'));
    console.log(`  visible now:  ${colour.visibleColour}${colour.patterns.length > 0 ? `  patterns: ${colour.patterns.join(', ')}` : ''}`);
    console.log(`  born:         ${colour.bornColour}`);
    console.log(`  base ${colour.baseColour}, cream ${colour.dilution}, grey ${colour.greyStage}, gaited ${colour.gaited ? 'yes' : 'no'}`);
    console.log(`  modifiers carried: ${[colour.dunPresent && 'dun', colour.champagnePresent && 'champagne', colour.silverPresent && 'silver', colour.roanPresent && 'roan'].filter(Boolean).join(', ') || 'none'}`);
  }
  return null;
}

function cmdBreed(world: World, options: Options): null {
  const state = loadState(options);
  const [aRaw, to, bRaw] = options.positional;
  if (to !== 'to' || aRaw === undefined || bRaw === undefined) throw new Error('usage: breed <id> to <id> [--foals n] [--care]');

  const sire = state.horses.find((h) => h.id === Number(aRaw));
  const dam = state.horses.find((h) => h.id === Number(bRaw));
  if (!sire || !dam) throw new Error('one of those horses is not in the barn');

  const foalCount = flagNumber(options, 'foals', 4);
  const care = flagBool(options, 'care');
  const foals = breedFoals({
    world,
    sire,
    dam,
    seed: deriveSeed(state.seed, `covering_${String(sire.id)}_${String(dam.id)}_${String(state.nextId)}`),
    gameDay: state.gameDay,
    foals: foalCount,
    prenatalCare: care,
    firstId: state.nextId,
    population: state.horses,
  });

  state.horses.push(...foals);
  state.nextId += foals.length;
  saveState(options, state);

  console.log(runHeader(world, options));
  console.log(heading(`${String(foalCount)} foals from #${String(sire.id)} x #${String(dam.id)}${care ? ', mare prenatal care BOUGHT' : ''}`));
  console.log(`COI of this pairing: ${pct(foals[0].coi, 2)}`);
  console.log('\nParents:');
  printBarn(world, [sire, dam], state.gameDay);
  console.log('\nFoals (shown at their parents\' age for a like-for-like read, since conformation no longer matures with age):');
  printBarn(world, foals.map((f) => ({ ...f, bornGameDay: sire.bornGameDay })), state.gameDay);

  const parentMean = [sire, dam].flatMap((h) => conformationOf(world, h).map((r) => r.traitScore));
  const foalMean = foals.flatMap((f) => conformationOf(world, f).map((r) => r.traitScore));
  console.log(`\nConformation: midparent ${num(stats(parentMean).mean, 1)} -> foals ${num(stats(foalMean).mean, 1)} (mean judge score per trait)`);
  console.log('The ratchet moved one gene one rung toward standard on every foal (three genes, if care was bought).');
  return null;
}

function cmdGeld(world: World, options: Options): null {
  const state = loadState(options);
  const horse = state.horses.find((h) => h.id === Number(options.positional[0]));
  if (!horse) throw new Error('no such horse in the barn');
  if (horse.sex !== 'stallion') throw new Error(`#${String(horse.id)} is a ${horse.sex}, not a stallion`);
  horse.sex = 'gelding';
  saveState(options, state);
  console.log(`#${String(horse.id)} is now a gelding. In a class, its negative noise is softened by show_gelding_noise_relief (${String(world.values.show_gelding_noise_relief)}).`);
  return null;
}

// ===========================================================================================
// sweep - the distributional baseline
// ===========================================================================================

function cmdSweep(world: World, options: Options): Metrics {
  const n = flagNumber(options, 'n', 400);
  const band = options.flags.band ?? world.values.founding_quality_band;
  const seed = flagNumber(options, 'seed', DEFAULT_SEED);
  const gameDay = flagNumber(options, 'day', DEFAULT_GAME_DAY);
  const breeds = breedsFor(world, options);
  const values = new Map<string, number>();

  console.log(runHeader(world, options));
  console.log(heading(`Founding stock at band "${band}" - ${String(n)} horses per breed`));

  const bandPairs = (world.values.quality_bands as Record<string, any>)[band].pairs;
  const confRows: (string | number)[][] = [];
  const abilityRows: (string | number)[][] = [];
  const allConfScores: number[] = [];

  for (const breed of breeds) {
    const horses = mintBarn(world, breed, n, band, deriveSeed(seed, `sweep_${breed.code}`), gameDay);
    const scores = conformationScores(world, horses);
    const share = labelShare(world, horses);
    const s = stats(scores);
    allConfScores.push(...scores);

    // How many Outstanding traits ONE horse has, not how many traits across the population are
    // Outstanding - the two answer different questions, and the band deal makes the first one
    // nearly constant (see the note printed under this table).
    const outstandingPerHorse = horses.map((h) => conformationOf(world, h).filter((r) => r.label === 'outstanding').length);
    const perHorse = stats(outstandingPerHorse);

    confRows.push([
      breed.code,
      num(s.mean, 1),
      num(s.sd, 1),
      num(s.p10, 0),
      num(s.p90, 0),
      pct(share.outstanding, 1),
      pct(share.good, 1),
      `${String(perHorse.min)}-${String(perHorse.max)} (median ${String(perHorse.median)})`,
    ]);

    // Ability, measured the way it matters: how far below its own breed ceiling a horse sits.
    for (const trait of ABILITY_TRAITS) {
      const window = breed.abilityRanges[trait];
      if (!window) continue;
      const belows = horses.map((h) => abilityOf(world, h, gameDay).find((r) => r.code === trait)!.belowCeiling!);
      const at = belows.filter((b) => b <= 0.5).length / belows.length;
      abilityRows.push([breed.code, trait, window.ceiling, num(window.ceiling - stats(belows).mean, 1), num(stats(belows).mean, 1), pct(at, 1), breed.ratchetTraits.includes(trait) ? 'yes' : 'no']);
    }

    metric(values, `${breed.code} conformation mean`, s.mean);
    metric(values, `${breed.code} outstanding share %`, share.outstanding);
  }

  console.log(subheading('Conformation - judge score per trait (0-100), and the words it bands into'));
  console.log(
    table(
      [
        { header: 'breed', width: 6 },
        { header: 'mean', width: 6, align: 'right' },
        { header: 'sd', width: 5, align: 'right' },
        { header: 'p10', width: 5, align: 'right' },
        { header: 'p90', width: 5, align: 'right' },
        { header: 'Outstanding', width: 11, align: 'right' },
        { header: 'Good', width: 7, align: 'right' },
        { header: 'Outstanding per horse', width: 21 },
      ],
      confRows
    )
  );
  console.log(`  Band edges: Outstanding >= ${String(world.values.conformation_label_outstanding_min)}, Good >= ${String(world.values.conformation_label_good_min)}, Acceptable >= ${String(world.values.conformation_label_acceptable_min)}.`);
  console.log('  The last column is the one to read. A band deals every horse the SAME LIST of pair-specs,');
  console.log('  shuffled across the five traits (slice 0028 §2.5), so the word PROFILE is nearly fixed and only');
  console.log(`  which trait holds which word varies. Today's "${band}" band is ${JSON.stringify(bandPairs)}:`);
  console.log('  one closest-bucket pair per horse, so about one Outstanding trait per horse. Deal two of them');
  console.log(`  and it doubles - try: --set quality_bands.${band}.pairs='[[0,0],[0,0],[1,1],[2,2],[3,3]]'`);

  console.log(subheading('Ability - every horse is measured against its own breed ceiling'));
  console.log(
    table(
      [
        { header: 'breed', width: 6 },
        { header: 'trait', width: 14 },
        { header: 'ceiling', width: 8, align: 'right' },
        { header: 'mean', width: 6, align: 'right' },
        { header: 'gap', width: 6, align: 'right' },
        { header: 'at ceiling', width: 10, align: 'right' },
        { header: 'improvable', width: 10 },
      ],
      abilityRows
    )
  );
  console.log('  "gap" is how far below the ceiling the average founding horse sits. Only improvable traits can close it.');

  const overall = stats(allConfScores);
  metric(values, 'conformation mean (all breeds)', overall.mean);
  metric(values, 'conformation sd (all breeds)', overall.sd);
  return { title: `sweep band=${band} n=${String(n)}`, values };
}

// ===========================================================================================
// colours
// ===========================================================================================

function cmdColours(world: World, options: Options): Metrics {
  const n = flagNumber(options, 'n', 2000);
  const band = options.flags.band ?? world.values.founding_quality_band;
  const seed = flagNumber(options, 'seed', DEFAULT_SEED);
  const gameDay = flagNumber(options, 'day', DEFAULT_GAME_DAY);
  const values = new Map<string, number>();

  console.log(runHeader(world, options));
  console.log(heading(`Colour census - ${String(n)} founding horses per breed`));

  for (const breed of breedsFor(world, options)) {
    const horses = mintBarn(world, breed, n, band, deriveSeed(seed, `colour_${breed.code}`), gameDay);
    const phenotypes = horses.map((h) => colourOf(world, h, gameDay));

    const colourCounts = new Map<string, number>();
    const patternCounts = new Map<string, number>();
    let gaited = 0;
    let anyPattern = 0;
    for (const p of phenotypes) {
      colourCounts.set(p.visibleColour, (colourCounts.get(p.visibleColour) ?? 0) + 1);
      for (const pattern of p.patterns) patternCounts.set(pattern, (patternCounts.get(pattern) ?? 0) + 1);
      if (p.gaited) gaited++;
      if (p.patterns.length > 0) anyPattern++;
    }

    console.log(subheading(`${breed.name} (${breed.code})`));
    const sortedColours = [...colourCounts.entries()].sort((a, b) => b[1] - a[1]);
    console.log(
      table(
        [{ header: 'visible colour', width: 26 }, { header: 'share', width: 7, align: 'right' }, { header: '', width: 22 }],
        sortedColours.map(([colour, count]) => [colour, pct(count / n, 1), bar(count / n)])
      )
    );
    if (patternCounts.size > 0) {
      console.log('  patterns: ' + [...patternCounts.entries()].sort((a, b) => b[1] - a[1]).map(([p, c]) => `${p} ${pct(c / n, 1)}`).join(', '));
    }
    console.log(`  any pattern: ${pct(anyPattern / n, 1)}    gaited: ${pct(gaited / n, 1)}    distinct colours seen: ${String(colourCounts.size)}`);

    metric(values, `${breed.code} distinct colours`, colourCounts.size);
    metric(values, `${breed.code} patterned %`, anyPattern / n);
    metric(values, `${breed.code} gaited %`, gaited / n);
  }
  console.log('\n  Grey masks colour with age, so a census at a different --day reads differently. Pattern');
  console.log('  penetrance (frame, splash) is a live tunable: --set pattern_penetrance.O=1.0');
  return { title: `colours n=${String(n)}`, values };
}

// ===========================================================================================
// class - the show simulation
// ===========================================================================================

function parseClassSpec(spec: string | undefined): { kind: ClassKind; breedCode?: string; disciplineCode?: string; traitCode?: TraitCode } {
  if (!spec) throw new Error('usage: class conformation:QH | class discipline:barrels | class ability:speed');
  const [kindRaw, arg] = spec.split(':');
  if (kindRaw === 'conformation') return { kind: 'conformation', breedCode: arg };
  if (kindRaw === 'discipline') return { kind: 'discipline', disciplineCode: arg };
  if (kindRaw === 'ability') {
    if (!ABILITY_TRAITS.includes(arg as TraitCode)) throw new Error(`unknown ability trait "${arg}". Known: ${ABILITY_TRAITS.join(', ')}`);
    return { kind: 'ability_test', traitCode: arg as TraitCode };
  }
  throw new Error(`unknown class kind "${kindRaw}" - use conformation, discipline or ability`);
}

/**
 * One rung of a track's ladder, measured: what it is worth in raw points, how often the trainee
 * actually wins with it, and the pure head-to-head figure that depends on nothing but the factor
 * and the noise SD.
 */
interface LadderRung {
  level: number;
  word: string;
  factor: number;
  rawPoints: number;
  wins: number;
  top3: number;
  headToHead: number;
}

interface ClassMeasurement {
  cls: LabClass;
  field: LabHorse[];
  byMerit: LabHorse[];
  meanRaw: Map<number, number>;
  wins: Map<number, number>;
  top3: Map<number, number>;
  bestWinShare: number;
  bestWinShareNoiseless: number;
  meritSpread: number;
  runnerUpGap: number;
  meanGap: number;
  /** null for an ability_test - decision 1, and the reason there is no branch anywhere else. */
  programmeCode: string | null;
  fieldLevel: number;
  traineeLevel: number;
  trainee: LabHorse;
  traineeRank: number;
  traineeMeanRaw: number;
  /** Empty for an ability_test. One entry per rung of the resolved track's ladder. */
  ladder: LadderRung[];
}

interface MeasureOptions {
  repeat: number;
  fieldSize: number;
  band: string;
  seed: number;
  gameDay: number;
  care: number;
  /** Merit rank (1 = the field's best) of the horse that gets --training. */
  traineeRank: number | null;
  traineeLevelRaw: string | undefined;
  fieldLevelRaw: string | undefined;
  useBarn: boolean;
  barnHorses: LabHorse[];
  /** Which breed fills a discipline or ability class, where the class itself admits all eight. */
  fieldBreedCode: string;
  /** Skip the per-rung ladder sweep - the cross-class summary does not always need it. */
  ladder: boolean;
}

/**
 * Builds a field, judges it `repeat` times, and measures the training ladder against it. Shared by
 * `class` (which prints the detail) and `training` (which prints one row per class), so the two can
 * never disagree about what a rung is worth.
 */
function measureClass(world: World, spec: ReturnType<typeof parseClassSpec>, opts: MeasureOptions): ClassMeasurement {
  const { repeat, seed, gameDay, care } = opts;

  // The field: the barn, if asked for and usable, topped up to fieldSize with freshly minted horses -
  // which is what the game's own top-up does, minus the two-tier NPC draw (see lab/shows.mts).
  let field: LabHorse[] = [];
  const classBreedCode = spec.kind === 'conformation' ? spec.breedCode!.toUpperCase() : opts.fieldBreedCode.toUpperCase();
  const breed = requireBreed(world, classBreedCode);
  if (opts.useBarn) {
    field = opts.barnHorses.filter((h) => spec.kind !== 'conformation' || h.breedCode === classBreedCode);
  }
  const minted = Math.max(0, opts.fieldSize - field.length);
  if (minted > 0) {
    field = [...field, ...mintBarn(world, breed, minted, opts.band, deriveSeed(seed, 'field'), gameDay, 'field', 1000)];
  }

  const makeClass = (classSeed: number) => buildClass(world, spec, classSeed);
  const cls = makeClass(deriveSeed(seed, 'class'));
  field = field.filter((h) => eligibleForClass(world, cls, h, gameDay, spec.kind === 'discipline' ? requireDiscipline(world, spec.disciplineCode!).minAgeGameDays : null));
  if (field.length < 2) throw new Error('fewer than two eligible horses in the field');

  // Slice 0027 §2.1: the class decides the programme code, and an ability_test decides "none".
  const programmeCode = trainingProgrammeForClass(spec.kind, spec.disciplineCode);
  const fieldLevel = programmeCode === null || opts.fieldLevelRaw === undefined ? 0 : parseTrainingLevel(opts.fieldLevelRaw, programmeCode, world.values);
  const traineeLevel = programmeCode === null || opts.traineeLevelRaw === undefined ? 0 : parseTrainingLevel(opts.traineeLevelRaw, programmeCode, world.values);

  const factorFor = (level: number): number => (programmeCode === null ? 1.0 : trainingFactorFor(programmeCode, level, world.values));

  /** Judges the field `repeat` times, each show drawing its own judge, exactly as the game does. */
  const run = (levels: Map<number, number>, wantNoiseless: boolean) => {
    const wins = new Map<number, number>();
    const top3 = new Map<number, number>();
    const meanRaw = new Map<number, number>();
    const winsNoiseless = new Map<number, number>();
    const gaps: number[] = [];
    const trainingFactors = new Map<number, number>();
    for (const [id, level] of levels) trainingFactors.set(id, factorFor(level));

    for (let r = 0; r < repeat; r++) {
      const repeatCls = makeClass(deriveSeed(seed, `class_${String(r)}`));
      const result = judgeClass({ world, cls: repeatCls, horses: field, gameDay, careModifier: care, trainingFactors });
      for (const entry of result) {
        meanRaw.set(entry.horse.id, (meanRaw.get(entry.horse.id) ?? 0) + entry.rawScore / repeat);
        if (entry.placing === 1) wins.set(entry.horse.id, (wins.get(entry.horse.id) ?? 0) + 1);
        if (entry.placing <= 3) top3.set(entry.horse.id, (top3.get(entry.horse.id) ?? 0) + 1);
      }
      gaps.push(result[0].finalScore - result[1].finalScore);

      if (wantNoiseless) {
        // The same shows judged with the judge's bad-day noise switched off entirely. Every show
        // still draws its own judge, so whatever upset remains is the judges disagreeing with each
        // other, which is a different thing from luck and is not tuned by the same number.
        const quiet = judgeClass({ world, cls: { ...repeatCls, noiseSd: 0 }, horses: field, gameDay, careModifier: care, trainingFactors });
        const winner = quiet.find((e) => e.placing === 1)!;
        winsNoiseless.set(winner.horse.id, (winsNoiseless.get(winner.horse.id) ?? 0) + 1);
      }
    }
    return { wins, top3, meanRaw, winsNoiseless, gaps };
  };

  // Merit order first, with the whole field on the same level, so "the best horse" means the best
  // BRED horse and never the best-funded one. rawScore is computed before the multiplier line, so
  // this ordering is identical whatever anybody's training level is - which is exactly why the
  // trainee can be nominated by merit rank.
  const levelEveryone = new Map<number, number>(field.map((h) => [h.id, fieldLevel]));
  const baseline = run(levelEveryone, true);
  const byMerit = [...field].sort((a, b) => (baseline.meanRaw.get(b.id) ?? 0) - (baseline.meanRaw.get(a.id) ?? 0));

  // Default trainee: the middle of the field. "Can training buy an average horse the class" is the
  // question §11.2 turns on - the best horse already wins and the worst one never will.
  const traineeRank = Math.max(1, Math.min(field.length, opts.traineeRank ?? Math.ceil(field.length / 2)));
  const trainee = byMerit[traineeRank - 1];
  const traineeMeanRaw = baseline.meanRaw.get(trainee.id) ?? 0;

  const withTrainee = (level: number) => {
    const levels = new Map(levelEveryone);
    levels.set(trainee.id, level);
    return levels;
  };

  const configured = traineeLevel === fieldLevel ? baseline : run(withTrainee(traineeLevel), false);

  const ladder: LadderRung[] = [];
  if (opts.ladder && programmeCode !== null) {
    for (let level = 0; level <= topLevel(world.values, trackOf(programmeCode)); level++) {
      const pass = level === fieldLevel ? baseline : run(withTrainee(level), false);
      const factor = factorFor(level);
      ladder.push({
        level,
        word: trainingWordFor(programmeCode, level, world.values),
        factor,
        rawPoints: traineeMeanRaw * (factor - 1.0),
        wins: (pass.wins.get(trainee.id) ?? 0) / repeat,
        top3: (pass.top3.get(trainee.id) ?? 0) / repeat,
        // Two identical horses, one trained: P(win) = Φ(Δ / (sd × √2)). Depends on nothing but the
        // factor and the noise SD, so it survives any retune of the genetics (§10.2).
        headToHead: cls.noiseSd > 0 ? normalCdf((traineeMeanRaw * (factor - factorFor(fieldLevel))) / (cls.noiseSd * Math.SQRT2)) : factor > factorFor(fieldLevel) ? 1 : 0.5,
      });
    }
  }

  return {
    cls,
    field,
    byMerit,
    meanRaw: baseline.meanRaw,
    wins: configured.wins,
    top3: configured.top3,
    bestWinShare: (baseline.wins.get(byMerit[0].id) ?? 0) / repeat,
    bestWinShareNoiseless: (baseline.winsNoiseless.get(byMerit[0].id) ?? 0) / repeat,
    meritSpread: (baseline.meanRaw.get(byMerit[0].id) ?? 0) - (baseline.meanRaw.get(byMerit[byMerit.length - 1].id) ?? 0),
    runnerUpGap: (baseline.meanRaw.get(byMerit[0].id) ?? 0) - (baseline.meanRaw.get(byMerit[1].id) ?? 0),
    meanGap: stats(baseline.gaps).mean,
    programmeCode,
    fieldLevel,
    traineeLevel,
    trainee,
    traineeRank,
    traineeMeanRaw,
    ladder,
  };
}

/** The flags `class` and `training` share, read once so the two commands cannot drift. */
function measureOptionsFrom(world: World, options: Options): MeasureOptions {
  const useBarn = flagBool(options, 'use-barn');
  return {
    repeat: flagNumber(options, 'repeat', 200),
    fieldSize: flagNumber(options, 'n', world.values.show_target_field_size),
    band: options.flags.band ?? world.values.founding_quality_band,
    seed: flagNumber(options, 'seed', DEFAULT_SEED),
    gameDay: flagNumber(options, 'day', DEFAULT_GAME_DAY),
    care: flagNumber(options, 'care', 1.0),
    traineeRank: options.flags.trainee === undefined ? null : flagNumber(options, 'trainee', 1),
    traineeLevelRaw: options.flags.training,
    fieldLevelRaw: options.flags['field-training'],
    useBarn,
    barnHorses: useBarn ? loadState(options).horses : [],
    fieldBreedCode: options.flags.breed ?? 'QH',
    ladder: true,
  };
}

function cmdClass(world: World, options: Options): Metrics {
  const spec = parseClassSpec(options.positional[0]);
  const opts = measureOptionsFrom(world, options);
  const values = new Map<string, number>();

  const m = measureClass(world, spec, opts);
  const cls = m.cls;
  const field = m.field;
  const repeatLabel = String(opts.repeat);

  console.log(runHeader(world, options));
  console.log(heading(`${cls.label} - judge ${cls.judgeName}, noise sd ${String(cls.noiseSd)}, field of ${String(field.length)}`));
  // Where the noise came from matters, because only one of the two sources is config: a discipline
  // class carries its own disciplines.default_noise_sd, which --set show_noise_sd cannot reach.
  if (spec.kind === 'discipline') {
    console.log(`  noise sd is disciplines.${String(spec.disciplineCode)}.default_noise_sd - a table column, NOT config's show_noise_sd (${String(world.values.show_noise_sd)}).`);
    console.log(`  To try another value: --set disciplines.${String(spec.disciplineCode)}.default_noise_sd=1`);
  } else {
    console.log('  noise sd is config\'s show_noise_sd. To try another value: --set show_noise_sd=8');
  }

  // Training, and which programme code this class reads (slice 0027 §2.1).
  if (m.programmeCode === null) {
    console.log('  training: NONE, and this is decision 1 rather than a gap. An ability test measures what a');
    console.log('  horse inherited and leaves a permanent word behind, so trainingProgrammeForClass returns null');
    console.log('  and the scorer is handed 1.0. --training and --field-training are ignored here on purpose.');
  } else {
    const track = trackOf(m.programmeCode);
    console.log(`  training: programme "${m.programmeCode}" (${track} track).`);
    console.log(
      `    #${String(m.trainee.id)}, merit rank ${String(m.traineeRank)} of ${String(field.length)}, at ${trainingWordFor(m.programmeCode, m.traineeLevel, world.values)} (x${num(trainingFactorFor(m.programmeCode, m.traineeLevel, world.values), 3)});` +
        ` the rest of the field at ${trainingWordFor(m.programmeCode, m.fieldLevel, world.values)} (x${num(trainingFactorFor(m.programmeCode, m.fieldLevel, world.values), 3)}).`
    );
    console.log(`    Change with --training <level|word|npc|top>, --field-training <...>, --trainee <merit rank>.`);
  }

  // One class, shown in full, so the arithmetic is visible.
  const trainingFactors = new Map<number, number>(
    field.map((h) => [h.id, m.programmeCode === null ? 1.0 : trainingFactorFor(m.programmeCode, h.id === m.trainee.id ? m.traineeLevel : m.fieldLevel, world.values)])
  );
  const single = judgeClass({ world, cls, horses: field, gameDay: opts.gameDay, careModifier: opts.care, trainingFactors });
  console.log(
    table(
      [
        { header: 'place', width: 5, align: 'right' },
        { header: 'ribbon', width: 7 },
        { header: 'horse', width: 12 },
        { header: 'raw', width: 7, align: 'right' },
        { header: 'noise', width: 7, align: 'right' },
        { header: 'age x', width: 6, align: 'right' },
        { header: 'apt x', width: 6, align: 'right' },
        { header: 'train x', width: 7, align: 'right' },
        { header: 'final', width: 7, align: 'right' },
      ],
      single.map((e) => [
        e.placing,
        e.ribbon ?? '',
        `#${String(e.horse.id)}${e.horse.id === m.trainee.id ? ' *' : ''}${e.horse.sex === 'gelding' ? ' (g)' : ''}`,
        num(e.rawScore, 2),
        num(e.noise, 2),
        num(e.ageModifier, 2),
        num(e.aptitude, 2),
        num(e.trainingFactor, 3),
        num(e.finalScore, 2),
      ])
    )
  );
  if (m.programmeCode !== null) console.log('  * the trainee.');

  // Then the same field over many judgings, which is the question that actually matters: does the
  // better horse win, or does the noise decide it?
  const traineeTrained = m.programmeCode !== null && m.traineeLevel !== m.fieldLevel;
  console.log(
    subheading(
      traineeTrained
        ? `Over ${repeatLabel} judgings - trainee #${String(m.trainee.id)} at ${trainingWordFor(m.programmeCode!, m.traineeLevel, world.values)}, rest of the field at ${trainingWordFor(m.programmeCode!, m.fieldLevel, world.values)}`
        : `Over ${repeatLabel} judgings of the same field`
    )
  );
  console.log(
    table(
      [
        { header: 'merit', width: 6, align: 'right' },
        { header: 'horse', width: 8 },
        { header: 'mean raw', width: 9, align: 'right' },
        { header: 'wins', width: 7, align: 'right' },
        { header: 'top 3', width: 7, align: 'right' },
        { header: '', width: 22 },
      ],
      m.byMerit.map((horse, i) => [
        i + 1,
        `#${String(horse.id)}${horse.id === m.trainee.id ? ' *' : ''}`,
        num(m.meanRaw.get(horse.id) ?? 0, 2),
        pct((m.wins.get(horse.id) ?? 0) / opts.repeat, 1),
        pct((m.top3.get(horse.id) ?? 0) / opts.repeat, 1),
        bar((m.wins.get(horse.id) ?? 0) / opts.repeat),
      ])
    )
  );
  console.log('  "mean raw" is judge-averaged and computed BEFORE the multiplier line, so merit order is the');
  console.log('  breeding order - training moves the wins column, never this one.');

  if (traineeTrained) {
    console.log(`\n  The two lines below describe the LEVEL field (everyone at ${trainingWordFor(m.programmeCode!, m.fieldLevel, world.values)}), which is the`);
    console.log('  baseline the merit order and the ladder below are both measured against - so they will not match');
    console.log('  the wins column above, where one horse has been trained.');
  }
  console.log(`\n  The best horse in this field wins ${pct(m.bestWinShare, 1)} of the time.`);
  console.log(`  With the judge's bad-day noise switched off, it wins ${pct(m.bestWinShareNoiseless, 1)} - the rest of that`);
  console.log('  gap is judges genuinely disagreeing with each other about what matters, which is a');
  console.log('  different thing from luck and is not tuned by the same number.');
  console.log(`\n  Merit spread across the field: ${num(m.meritSpread, 2)} points, and only ${num(m.runnerUpGap, 2)} between first and second.`);
  console.log(`  Noise sd: ${String(cls.noiseSd)}. When noise is large next to the gap between the top two horses,`);
  console.log('  breeding a better horse stops paying and the class becomes a raffle.');

  metric(values, 'best horse win share %', m.bestWinShare);
  metric(values, 'best horse win share, no noise %', m.bestWinShareNoiseless);
  metric(values, 'merit spread (points)', m.meritSpread);
  metric(values, 'merit gap 1st to 2nd', m.runnerUpGap);
  metric(values, 'noise sd', cls.noiseSd);
  metric(values, 'noise / merit gap 1st-2nd', cls.noiseSd / Math.max(0.01, m.runnerUpGap));
  metric(values, 'mean 1st-2nd gap', m.meanGap);

  printLadder(world, m, opts.repeat, values);
  return { title: `class ${options.positional[0]} field=${String(field.length)} repeat=${repeatLabel}`, values };
}

/**
 * The ladder, priced against THIS field. This is the table slice 0027 §11.2 turns on: +6% is
 * comfortably safe against genetics and possibly not safe against a same-rank field, and the two
 * readings are only distinguishable with the field's own merit spread in front of you.
 */
function printLadder(world: World, m: ClassMeasurement, repeat: number, values: Map<string, number>): void {
  if (m.programmeCode === null || m.ladder.length === 0) return;
  const track = trackOf(m.programmeCode);
  const cfg = trackConfig(world.values, track);

  console.log(subheading(`The ${track} ladder, priced against this field`));
  console.log(`  Trainee: #${String(m.trainee.id)}, merit rank ${String(m.traineeRank)} of ${String(m.field.length)}, mean raw ${num(m.traineeMeanRaw, 2)}.`);
  console.log(`  Every row is that one horse at that level with the rest of the field at ${trainingWordFor(m.programmeCode, m.fieldLevel, world.values)}.\n`);
  console.log(
    table(
      [
        { header: 'level', width: 5, align: 'right' },
        { header: 'word', width: 13 },
        { header: 'factor', width: 7, align: 'right' },
        { header: 'raw pts', width: 8, align: 'right' },
        { header: 'of spread', width: 9, align: 'right' },
        { header: 'x 1st-2nd', width: 9, align: 'right' },
        { header: 'wins', width: 7, align: 'right' },
        { header: 'top 3', width: 7, align: 'right' },
        { header: 'head to head', width: 12, align: 'right' },
      ],
      m.ladder.map((rung) => [
        rung.level,
        rung.word,
        num(rung.factor, 3),
        `+${num(rung.rawPoints, 2)}`,
        pct(rung.rawPoints / Math.max(0.01, m.meritSpread), 0),
        num(rung.rawPoints / Math.max(0.01, m.runnerUpGap), 2),
        pct(rung.wins, 1),
        pct(rung.top3, 1),
        pct(rung.headToHead, 1),
      ])
    )
  );
  console.log('  "raw pts"      what the factor is worth on this horse\'s own score.');
  console.log('  "of spread"    that, as a share of the whole field\'s merit spread. Near or above 100% means one');
  console.log('                 purchase buys more than every genetic difference in the class put together.');
  console.log('  "x 1st-2nd"    that, against the gap between the field\'s best two horses.');
  console.log('  "head to head" two IDENTICAL horses, one trained to this level: Phi(delta / (sd x root 2)). It depends');
  console.log('                 on nothing but the factor and the noise sd, so it outlives any retune of the genetics.');

  const top = m.ladder[m.ladder.length - 1];
  const untrained = m.ladder[0];
  console.log(`\n  Top of the ladder is +${pct(top.factor - 1, 1)}. Against care's +-${pct(Math.max(world.values.care_modifier_max - 1, 1 - world.values.care_modifier_min), 1)} and age's decline, and against`);
  console.log('  genetics: one conformation trait moved Weak -> Outstanding is worth far more than this whole ladder.');
  console.log(`  This horse goes from ${pct(untrained.wins, 1)} of classes to ${pct(top.wins, 1)} by buying every rung.`);
  console.log(`  Config: --set training_tracks.${track}.factors='${JSON.stringify(cfg.factors)}' to try another ladder.`);

  metric(values, `${track} top factor`, top.factor);
  metric(values, `${track} top raw points`, top.rawPoints);
  metric(values, `${track} top / merit spread`, top.rawPoints / Math.max(0.01, m.meritSpread));
  metric(values, 'trainee win share, untrained %', untrained.wins);
  metric(values, 'trainee win share, configured %', (m.wins.get(m.trainee.id) ?? 0) / repeat);
  metric(values, 'trainee win share, top level %', top.wins);
  metric(values, 'trainee head to head, top level %', top.headToHead);
}

// ===========================================================================================
// training - the two ladders, side by side, against the fields they actually compete in
// ===========================================================================================

/**
 * Slice 0027 decision 5 says Groundwork and In-Saddle are tuned independently, and §10.2 says the
 * measured reason is that the two fields behave differently: the same +6% was 85% of a conformation
 * field's whole merit spread and 46% of a barrels field's. This command is that comparison,
 * regenerated rather than hand-copied, so it can be re-run after every retune.
 *
 * It is also §10.3's three owed numbers in one place - the trained horse's win share, the untrained
 * player horse against a field at npc_level, and both again per discipline.
 */
function cmdTraining(world: World, options: Options): Metrics {
  const opts = measureOptionsFrom(world, options);
  const values = new Map<string, number>();
  const confBreed = (options.flags.breed ?? 'QH').toUpperCase();

  // One conformation class (the Groundwork track) and every enabled discipline (the In-Saddle one).
  const specs: ReturnType<typeof parseClassSpec>[] = [parseClassSpec(`conformation:${confBreed}`)];
  const only = options.flags.discipline;
  // A gaited class admits only gaited horses, and a field of Quarter Horses contains none - the row
  // would be arithmetic over horses that could never enter. Named explicitly with --discipline it is
  // still measured, on the assumption the caller has picked a gaited breed to fill it with.
  for (const d of world.disciplines.filter((x) => x.enabled && (only === undefined ? !x.requiresGait : x.code === only))) {
    specs.push(parseClassSpec(`discipline:${d.code}`));
  }

  console.log(runHeader(world, options));
  console.log(heading(`Training ladders against real fields - ${String(opts.fieldSize)} same-band horses, ${String(opts.repeat)} judgings each`));
  if (world.trainingTracksAreProposed) {
    console.log('  These factors are slice 0027 §2.2\'s PROPOSAL, carried in docs/analysis/lab/training.mts until');
    console.log('  migration 0197 seeds a real training_tracks blob. Everything else here is the shipped engine.');
  }
  console.log('  The trainee is the field\'s median horse by merit; the rest of the field is Untrained unless');
  console.log('  --field-training says otherwise. Override with --trainee <rank>, --field-training npc.');
  console.log(`  Every discipline field here is one breed (${confBreed}) - a real discipline class admits all eight, so`);
  console.log('  read the spreads as within-breed. --breed <code> moves both the conformation class and the fields.\n');

  const rows: (string | number)[][] = [];
  const ladderRows: (string | number)[][] = [];
  for (const spec of specs) {
    const m = measureClass(world, spec, opts);
    if (m.programmeCode === null) continue;
    const track = trackOf(m.programmeCode);
    const top = m.ladder[m.ladder.length - 1];
    const untrained = m.ladder[0];

    rows.push([
      m.cls.label,
      track,
      num(m.cls.noiseSd, 1),
      num(m.traineeMeanRaw, 1),
      num(m.meritSpread, 2),
      num(m.runnerUpGap, 2),
      `+${num(top.rawPoints, 2)}`,
      pct(top.rawPoints / Math.max(0.01, m.meritSpread), 0),
      pct(untrained.wins, 1),
      pct(top.wins, 1),
      pct(top.headToHead, 1),
    ]);

    for (const rung of m.ladder) {
      ladderRows.push([m.cls.label, rung.level, rung.word, num(rung.factor, 3), `+${num(rung.rawPoints, 2)}`, pct(rung.wins, 1), pct(rung.top3, 1), pct(rung.headToHead, 1)]);
    }

    metric(values, `${m.cls.label}: top-level win share %`, top.wins);
    metric(values, `${m.cls.label}: untrained win share %`, untrained.wins);
    metric(values, `${m.cls.label}: top / merit spread`, top.rawPoints / Math.max(0.01, m.meritSpread));
    metric(values, `${m.cls.label}: head to head %`, top.headToHead);
  }

  console.log(
    table(
      [
        { header: 'class', width: 26 },
        { header: 'track', width: 11 },
        { header: 'noise', width: 6, align: 'right' },
        { header: 'raw', width: 6, align: 'right' },
        { header: 'spread', width: 7, align: 'right' },
        { header: '1st-2nd', width: 8, align: 'right' },
        { header: 'top pts', width: 8, align: 'right' },
        { header: 'of spread', width: 9, align: 'right' },
        { header: 'untrained', width: 9, align: 'right' },
        { header: 'at top', width: 7, align: 'right' },
        { header: 'h2h', width: 6, align: 'right' },
      ],
      rows
    )
  );
  console.log('  "untrained" and "at top" are the SAME horse - the field\'s median - winning that share of classes');
  console.log('  with no training and with the whole ladder bought. The distance between them is what training buys.');
  console.log('  "of spread" near 100% means one purchase outweighs every genetic difference in the class.');

  console.log(subheading('Every rung, every class'));
  console.log(
    table(
      [
        { header: 'class', width: 26 },
        { header: 'level', width: 5, align: 'right' },
        { header: 'word', width: 13 },
        { header: 'factor', width: 7, align: 'right' },
        { header: 'raw pts', width: 8, align: 'right' },
        { header: 'wins', width: 7, align: 'right' },
        { header: 'top 3', width: 7, align: 'right' },
        { header: 'h2h', width: 7, align: 'right' },
      ],
      ladderRows
    )
  );

  console.log(subheading('What to do with this'));
  console.log('  Tune one track without touching the other - that is decision 5, and it is why there are two blobs:');
  console.log('    compare training --set training_tracks.groundwork.factors=\'[1,1.015,1.025,1.032,1.04]\'');
  console.log('  Ask §4\'s owed question - is day one still competitive once the computer field is trained:');
  console.log('    training --field-training npc --training 0');
  console.log('  Ask §11.2 directly - is the top rung bigger than the field it competes in:');
  console.log('    read the "of spread" column above, and the "x 1st-2nd" column in `class`.');
  console.log('\n  NOT measured here, and not measurable here: programme cost, length, sessions (no money, turns or');
  console.log('  tick in this lab), market_factors (no appraise()), and the workload weights (no incidents).');
  console.log('  Those four groups are real tunables and this tool is silent on them - see lab/training.mts.');

  return { title: `training field=${String(opts.fieldSize)} repeat=${String(opts.repeat)}`, values };
}

// ===========================================================================================
// noise - re-deriving every discipline's default_noise_sd against the engine as built
// ===========================================================================================

/**
 * Slice 0027 §11.3, which is not slice 0027's defect but blocks half its tuning. Slice 0012 §6.5
 * worked out each discipline's population SPREAD, concluded "seed default_noise_sd = 3.0 for all
 * six", and migration 0108 then seeded five of them with the SPREAD column instead - so five
 * disciplines carry roughly double the intended luck and barrels is the only one seeded right.
 *
 * It cannot simply be set back to 3.0, because 3.0 was derived from ability landing at N(50, 11) -
 * the pre-0029 model. Slice 0029 replaced that entirely. So this command re-derives all six the way
 * §6.5 derived them, but from the engine as it is now: measure the population spread, and keep noise
 * in the same proportion to signal that a conformation class actually has today.
 */
function cmdNoise(world: World, options: Options): Metrics {
  const n = flagNumber(options, 'n', 400);
  const band = options.flags.band ?? world.values.founding_quality_band;
  const seed = flagNumber(options, 'seed', DEFAULT_SEED);
  const gameDay = flagNumber(options, 'day', DEFAULT_GAME_DAY);
  const values = new Map<string, number>();

  console.log(runHeader(world, options));
  console.log(heading(`Population score spread - ${String(n)} horses per breed, band "${band}"`));
  console.log('  Raw scores only: before noise, before the multiplier line. This is the SIGNAL a class has to');
  console.log('  separate horses with, and it is what a noise SD has to be sized against.\n');

  // The reference: what proportion of signal conformation's own show_noise_sd represents. Every
  // discipline is then held to the same ratio, which is §6.5's rule stated as a rule rather than as
  // a number that has since gone stale.
  const confSpreads: number[] = [];
  const confRows: (string | number)[][] = [];
  for (const breed of breedsInPlay(world).filter((b) => b.ideal)) {
    const horses = mintBarn(world, breed, n, band, deriveSeed(seed, `noise_${breed.code}`), gameDay);
    const cls = buildClass(world, { kind: 'conformation', breedCode: breed.code }, deriveSeed(seed, 'noise_class'));
    const scores = judgeClass({ world, cls: { ...cls, noiseSd: 0 }, horses, gameDay }).map((e) => e.rawScore);
    const s = stats(scores);
    confSpreads.push(s.sd);
    confRows.push([breed.code, num(s.mean, 1), num(s.sd, 2), num(s.p10, 1), num(s.p90, 1), num(world.values.show_noise_sd / Math.max(0.01, s.sd), 2)]);
  }
  console.log(subheading('Conformation classes - the reference, because show_noise_sd (5) was tuned for these'));
  console.log(
    table(
      [
        { header: 'breed', width: 6 },
        { header: 'mean', width: 7, align: 'right' },
        { header: 'spread', width: 7, align: 'right' },
        { header: 'p10', width: 7, align: 'right' },
        { header: 'p90', width: 7, align: 'right' },
        { header: 'noise/spread', width: 12, align: 'right' },
      ],
      confRows
    )
  );

  const referenceSpread = stats(confSpreads).mean;
  const referenceRatio = world.values.show_noise_sd / Math.max(0.01, referenceSpread);
  console.log(`\n  Mean conformation spread ${num(referenceSpread, 2)} against show_noise_sd ${String(world.values.show_noise_sd)}: a ratio of ${num(referenceRatio, 2)}.`);
  console.log('  Slice 0012 §6.5 estimated that ratio at 0.5 (noise 5, spread 10) off the founder distribution;');
  console.log('  the number above is what it actually is, post-0028/0029, measured rather than estimated.');

  console.log(subheading('Discipline classes - what each one carries, and what the same ratio implies'));
  const discRows: (string | number)[][] = [];
  // A gaited class is left out: it admits only gaited horses, so a spread measured over an ordinary
  // population would not describe the field it actually gets.
  for (const discipline of world.disciplines.filter((d) => d.enabled && !d.requiresGait)) {
    const perBreed: number[] = [];
    for (const breed of breedsInPlay(world)) {
      const horses = mintBarn(world, breed, n, band, deriveSeed(seed, `noise_${breed.code}`), gameDay);
      const cls = buildClass(world, { kind: 'discipline', disciplineCode: discipline.code }, deriveSeed(seed, 'noise_class'));
      const scores = judgeClass({ world, cls: { ...cls, noiseSd: 0 }, horses, gameDay }).map((e) => e.rawScore);
      perBreed.push(stats(scores).sd);
    }
    // A discipline class admits all eight breeds at once, so its real spread is the across-breed one,
    // not any single breed's. Both are printed: the within-breed figure is what a one-breed barn sees.
    const withinBreed = perBreed.length > 0 ? stats(perBreed).mean : NaN;
    const implied = withinBreed * referenceRatio;
    discRows.push([
      discipline.code,
      num(discipline.defaultNoiseSd, 2),
      num(withinBreed, 2),
      num(discipline.defaultNoiseSd / Math.max(0.01, withinBreed), 2),
      num(implied, 2),
      // Proportional, not absolute: these are values around 3-9, so a fixed 0.5 tolerance would
      // flag everything. The comparison that matters is the ratio-of-ratios - is this class
      // luckier, relative to its own signal, than a conformation class is relative to its.
      num(discipline.defaultNoiseSd / Math.max(0.01, implied), 2),
      discipline.defaultNoiseSd > implied * 1.25 ? 'luckier than conformation' : discipline.defaultNoiseSd < implied * 0.75 ? 'less lucky than conformation' : 'in proportion',
    ]);
    metric(values, `${discipline.code} spread`, withinBreed);
    metric(values, `${discipline.code} implied noise sd`, implied);
  }
  console.log(
    table(
      [
        { header: 'discipline', width: 12 },
        { header: 'seeded', width: 7, align: 'right' },
        { header: 'spread', width: 7, align: 'right' },
        { header: 'noise/spread', width: 12, align: 'right' },
        { header: 'implied', width: 8, align: 'right' },
        { header: 'seeded/implied', width: 14, align: 'right' },
        { header: '', width: 30 },
      ],
      discRows
    )
  );
  console.log('  "seeded"  what disciplines.default_noise_sd holds today (migrations 0063 and 0108).');
  console.log('  "implied" that discipline\'s own measured spread x the conformation ratio above - i.e. §6.5\'s');
  console.log('            own rule, re-derived against the engine as built rather than against N(50, 11).');

  console.log(subheading('Read this before writing the migration slice 0027 §11.3 asks for'));
  console.log('  §11.3 says migration 0108 copied §6.5\'s population-SPREAD column into the noise column, leaving');
  console.log('  five disciplines at roughly double the intended luck and barrels the only one seeded right.');
  console.log('  THE MEASUREMENT ABOVE DOES NOT SUPPORT THAT, and it is stable across all three quality bands.');
  console.log('  §6.5\'s arithmetic assumed ability landing at N(50, 11) and a conformation spread near 10. Slice');
  console.log('  0028 dealt bands and slice 0029\'s window clamp both collapsed those: a single-band population');
  console.log(`  now spreads about ${num(referenceSpread, 1)} in conformation, so show_noise_sd 5 is already about ${num(referenceRatio, 1)}x the signal.`);
  console.log('  Held to that same proportion, the five 0108 values come out close to right and BARRELS at 3.0 is');
  console.log('  the outlier in the other direction - the least luck-driven class in the game.');
  console.log('\n  Which does not settle it, because the reference population is the real judgement call:');
  console.log('    - measured across a BAND (this table), a rank-bracketed class is what a child actually enters;');
  console.log('    - measured across the whole population, spreads are wider and every implied value rises.');
  console.log('  Run this at --band low/mid/high before deciding, and decide the reference population first.');
  console.log('  Either way §11.3\'s instruction stands - re-derive all six BEFORE tuning In-Saddle - and its');
  console.log('  stated premise about which five are wrong is what this command exists to check.');
  console.log('\n  Try one: compare class discipline:barrels --set disciplines.barrels.default_noise_sd=6');

  metric(values, 'conformation spread', referenceSpread);
  metric(values, 'conformation noise/spread ratio', referenceRatio);
  return { title: `noise n=${String(n)} band=${band}`, values };
}

// ===========================================================================================
// programme - generations
// ===========================================================================================

function selectionScore(world: World, horse: LabHorse, gameDay: number, mode: string, breed: LabBreed): number {
  const conf = conformationOf(world, horse);
  const confScore = conf.reduce((a, r) => a + r.traitScore, 0) / Math.max(1, conf.length);
  if (mode === 'conformation') return confScore;
  const abil = abilityOf(world, horse, gameDay).filter((r) => breed.ratchetTraits.includes(r.code));
  const abilScore = abil.reduce((a, r) => a + r.expressed, 0) / Math.max(1, abil.length);
  if (mode === 'ability') return abilScore;
  return (confScore + abilScore) / 2;
}

function cmdProgramme(world: World, options: Options): Metrics {
  const breed = requireBreed(world, options.flags.breed ?? 'QH');
  const gens = flagNumber(options, 'gens', 6);
  const runs = flagNumber(options, 'runs', 60);
  const foalsPerCovering = flagNumber(options, 'foals', 4);
  const barnSize = flagNumber(options, 'barn', 6);
  const band = options.flags.band ?? world.values.founding_quality_band;
  const care = flagBool(options, 'care');
  const mode = options.flags.select ?? 'both';
  const seed = flagNumber(options, 'seed', DEFAULT_SEED);
  const gameDay = flagNumber(options, 'day', DEFAULT_GAME_DAY);
  const values = new Map<string, number>();

  console.log(runHeader(world, options));
  console.log(heading(`Breeding programme - ${breed.name}, ${String(gens)} generations, ${String(runs)} runs`));
  console.log(`Each generation: breed the best stallion to the best mare, ${String(foalsPerCovering)} foals, keep the best of each sex.`);
  console.log(`Selecting on: ${mode}. Mare prenatal care: ${care ? 'bought every time' : 'never bought'}. Band: ${band}.`);

  // Every generation is READ at the same age - fully mature - so a climb is a climb in genetics and
  // never an artefact of one generation being younger than the last. Ability alone is realized by
  // age (conformation stopped being, slice 0028 §2.4), so without this the foals would look worse
  // than their parents purely for being three-year-olds.
  const evalAgeGameDays = Math.max(world.values.conformation_maturity_years * world.values.game_days_per_year, world.values.min_breeding_age_game_days);
  const atEvalAge = (horse: LabHorse): LabHorse => ({ ...horse, bornGameDay: gameDay - evalAgeGameDays });

  // Per generation, across runs: conformation, outstanding share, ability as a share of the breed's
  // own ceiling, and COI - which is the one that explains the other three.
  const confByGen: number[][] = Array.from({ length: gens + 1 }, () => []);
  const outstandingByGen: number[][] = Array.from({ length: gens + 1 }, () => []);
  const abilityByGen: number[][] = Array.from({ length: gens + 1 }, () => []);
  const coiByGen: number[][] = Array.from({ length: gens + 1 }, () => []);

  for (let run = 0; run < runs; run++) {
    const runSeed = deriveSeed(seed, `run_${String(run)}`);
    let population = mintBarn(world, breed, barnSize, band, runSeed, gameDay).map(atEvalAge);
    let nextId = barnSize + 1;

    for (let gen = 0; gen <= gens; gen++) {
      const scored = [...population].sort((a, b) => selectionScore(world, b, gameDay, mode, breed) - selectionScore(world, a, gameDay, mode, breed));
      const best = scored[0];
      const confRows = conformationOf(world, best);
      confByGen[gen].push(confRows.reduce((a, r) => a + r.traitScore, 0) / confRows.length);
      outstandingByGen[gen].push(confRows.filter((r) => r.label === 'outstanding').length / confRows.length);
      const abilRows = abilityOf(world, best, gameDay).filter((r) => breed.ratchetTraits.includes(r.code));
      abilityByGen[gen].push(abilRows.reduce((a, r) => a + r.expressed / (r.window?.ceiling ?? 99), 0) / Math.max(1, abilRows.length));
      coiByGen[gen].push(best.coi);

      if (gen === gens) break;

      const sire = scored.find((h) => h.sex !== 'mare') ?? scored[0];
      const dam = scored.find((h) => h.sex === 'mare') ?? scored[1] ?? scored[0];
      const foals = breedFoals({
        world,
        sire,
        dam,
        seed: deriveSeed(runSeed, `gen_${String(gen)}`),
        gameDay,
        foals: foalsPerCovering,
        prenatalCare: care,
        firstId: nextId,
        population,
      });
      nextId += foals.length;
      // The next generation is the foals; a real barn keeps its parents too, but selecting from
      // foals only is what makes a generation count mean something.
      population = foals.map(atEvalAge);
    }
  }

  const rows = [];
  for (let gen = 0; gen <= gens; gen++) {
    const conf = stats(confByGen[gen]);
    rows.push([
      gen,
      num(conf.mean, 1),
      num(conf.p10, 1),
      num(conf.p90, 1),
      pct(stats(outstandingByGen[gen]).mean, 1),
      pct(stats(abilityByGen[gen]).mean, 1),
      pct(stats(coiByGen[gen]).mean, 1),
      bar(Math.max(0, (conf.mean - 40) / 60)),
    ]);
  }
  console.log(
    table(
      [
        { header: 'gen', width: 4, align: 'right' },
        { header: 'conf mean', width: 10, align: 'right' },
        { header: 'p10', width: 6, align: 'right' },
        { header: 'p90', width: 6, align: 'right' },
        { header: 'traits Outstanding', width: 18, align: 'right' },
        { header: 'ability vs ceiling', width: 18, align: 'right' },
        { header: 'COI', width: 7, align: 'right' },
        { header: '', width: 22 },
      ],
      rows
    )
  );
  console.log('  "conf mean" is the best horse in that generation, averaged over runs (judge score per trait).');
  console.log('  "ability vs ceiling" is how much of its breed\'s own maximum the horse has reached.');
  console.log('  Every generation is read at the same mature age, so none of this is an age effect.');
  console.log(`  COI costs ability and NOTHING ELSE: realization() multiplies an ability value by (1 - COI x`);
  console.log(`  inbreeding_depression_factor=${String(world.values.inbreeding_depression_factor)}), and conformation stopped going through realization() at slice 0028.`);

  metric(values, 'gen 0 conformation', stats(confByGen[0]).mean);
  metric(values, `gen ${String(gens)} conformation`, stats(confByGen[gens]).mean);
  metric(values, 'conformation gained', stats(confByGen[gens]).mean - stats(confByGen[0]).mean);
  metric(values, `gen ${String(gens)} outstanding share %`, stats(outstandingByGen[gens]).mean);
  metric(values, 'gen 0 ability vs ceiling %', stats(abilityByGen[0]).mean);
  metric(values, `gen ${String(gens)} ability vs ceiling %`, stats(abilityByGen[gens]).mean);
  metric(values, `gen ${String(gens)} COI %`, stats(coiByGen[gens]).mean);
  return { title: `programme ${breed.code} gens=${String(gens)} care=${String(care)}`, values };
}

// ===========================================================================================
// compare - today's world against an idea
// ===========================================================================================

function cmdCompare(options: Options): null {
  const inner: Options = { ...options, command: options.positional[0] ?? 'help', positional: options.positional.slice(1) };
  if (options.set.length === 0) throw new Error('compare needs at least one --set key=value to compare against');

  const quiet = { ...inner };
  console.log(heading(`BASELINE - the game as built`));
  const baseWorld = loadWorld({ set: [] });
  const baseline = dispatch(baseWorld, quiet);

  console.log(heading(`VARIANT - ${options.set.join(', ')}`));
  const variantWorld = loadWorld({ set: options.set });
  const variant = dispatch(variantWorld, quiet);

  if (!baseline || !variant) {
    console.log('\n(That command prints a horse rather than a distribution, so there is nothing to line up side by side.');
    console.log(' Use sweep, colours, class or programme with compare.)');
    return null;
  }

  console.log(heading('SIDE BY SIDE'));
  let anyMoved = false;
  for (const [key, value] of baseline.values) {
    if (Math.abs((variant.values.get(key) ?? NaN) - value) > 1e-9) anyMoved = true;
  }
  const rows = [...baseline.values.keys()].map((key) => {
    const a = baseline.values.get(key)!;
    const b = variant.values.get(key) ?? NaN;
    const isPct = key.endsWith('%');
    const delta = b - a;
    const arrow = Math.abs(delta) < 1e-9 ? 'same' : delta > 0 ? `+${isPct ? pct(delta, 1) : num(delta, 2)}` : `${isPct ? pct(delta, 1) : num(delta, 2)}`;
    return [key, isPct ? pct(a, 1) : num(a, 2), isPct ? pct(b, 1) : num(b, 2), arrow];
  });
  console.log(
    table(
      [{ header: 'measure', width: 46 }, { header: 'as built', width: 10, align: 'right' }, { header: 'with change', width: 12, align: 'right' }, { header: 'delta', width: 10, align: 'right' }],
      rows
    )
  );

  if (!anyMoved) {
    console.log('\n  NOTHING MOVED. Either the change genuinely does not matter here, or the key you set is not');
    console.log('  read by this command. Two things that catch people out:');
    console.log('    - a discipline class takes its noise from disciplines.default_noise_sd, not show_noise_sd;');
    console.log('    - the keys listed under "world" as NOT READ BY THE GAME do nothing anywhere.');
    console.log('  Run "world --grep <key>" to check.');
  }
  return null;
}

// ===========================================================================================
// Dispatch
// ===========================================================================================

function dispatch(world: World, options: Options): Metrics | null {
  switch (options.command) {
    case 'world':
      return cmdWorld(world, options);
    case 'breeds':
      return cmdBreeds(world, options);
    case 'new':
      return cmdNew(world, options);
    case 'list':
      return cmdList(world, options);
    case 'show':
      return cmdShow(world, options);
    case 'breed':
      return cmdBreed(world, options);
    case 'geld':
      return cmdGeld(world, options);
    case 'sweep':
      return cmdSweep(world, options);
    case 'colours':
    case 'colors':
      return cmdColours(world, options);
    case 'class':
      return cmdClass(world, options);
    case 'training':
      return cmdTraining(world, options);
    case 'noise':
      return cmdNoise(world, options);
    case 'programme':
    case 'program':
      return cmdProgramme(world, options);
    default:
      throw new Error(`unknown command "${options.command}". Run with no arguments for the list.`);
  }
}

function usage(): void {
  const source = readFileSync(new URL(import.meta.url), 'utf8');
  const header = source.split('\n').filter((line) => line.startsWith('//'));
  console.log(header.map((line) => line.replace(/^\/\/ ?/, '')).join('\n'));
}

function main(): void {
  const options = parseArgs(argv.slice(2));
  if (options.command === 'help' || flagBool(options, 'help')) {
    usage();
    return;
  }

  try {
    if (options.command === 'reset') {
      const path = statePath(options);
      if (existsSync(path)) unlinkSync(path);
      console.log(`barn deleted (${path})`);
      return;
    }
    if (options.command === 'compare') {
      cmdCompare(options);
      return;
    }
    dispatch(loadWorld({ set: options.set }), options);
  } catch (err) {
    console.error(`\nhorse-lab: ${(err as Error).message}\n`);
    process.exitCode = 1;
  }
}

main();
