// THE WORLD the lab runs in: a real, migrated database, built in memory from the actual files in
// /migrations, and read with the actual parsers in src/. Nothing here is a copy of the game's data -
// if a migration retunes a breed's ideal vector or a config number, the next run of the lab picks it
// up with no edit to this file.
//
// Why in-memory SQLite rather than a hand-written table of constants: `node:sqlite` ships with Node
// (no dependency to install, CLAUDE.md §3), D1 is SQLite, and all 189 migrations apply to it
// unmodified. That means the lab's Quarter Horse standard, ability windows, quality bands, judges,
// disciplines and lethal conditions are the same rows the deployed game reads.
//
// NOT type-checked by `npx tsc --noEmit`: tsconfig.json covers src and test only, and this file
// needs @types/node (node:sqlite, node:fs) whose globals conflict with @cloudflare/workers-types -
// the same trade-off tsconfig's own exclude list already makes for test/market/sale-d1.test.ts.
// Node type-strips it at run time instead.

import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { parseIdealVector, type IdealVector } from '../../../src/engines/showing/score';
import { parseAbilityRanges, ratchetEligibleTraits, type AbilityRanges } from '../../../src/engines/breeds/abilityRange';
import { parseAllelePool, type AllelePool } from '../../../src/engines/founding/pool';
import { parseDisciplineAptitudes, type DisciplineAptitudes } from '../../../src/engines/breeds/identity';
import type { TraitCode } from '../../../src/engines/genetics/polygenic';
import type { LethalTrigger } from '../../../src/engines/founding/generate';
import { ensureTrainingTracks } from './training.mts';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(HERE, '..', '..', '..');

export interface LabBreed {
  id: number;
  code: string;
  name: string;
  enabled: boolean;
  ideal: IdealVector | null;
  abilityRanges: AbilityRanges;
  /** The breed's own top-three-by-ceiling traits - the only ones its foals can ever ratchet toward
   * (src/engines/breeds/abilityRange.ts's ratchetEligibleTraits). */
  ratchetTraits: TraitCode[];
  pool: AllelePool;
  aptitudes: DisciplineAptitudes;
}

export interface LabDiscipline {
  code: string;
  name: string;
  abilityWeightsJson: string;
  minAgeGameDays: number;
  defaultNoiseSd: number;
  requiresGait: boolean;
  enabled: boolean;
}

export interface LabJudge {
  id: number;
  code: string;
  name: string;
  kind: 'conformation' | 'discipline';
  traitWeightsJson: string;
  abilityWeightsJson: string | null;
}

export interface World {
  /** config.values, with any --set overrides already folded in. Read by every engine call the lab
   * makes, exactly as src/lib/config-cache.ts hands it to the game. */
  values: Record<string, any>;
  /** True when `training_tracks` came from the lab's own copy of slice 0027 §2.2 rather than from a
   * migration - i.e. slice 0027 is still unbuilt. Printed in every run header, so a proposal is
   * never mistaken for a measurement of the shipped game. See lab/training.mts's header. */
  trainingTracksAreProposed: boolean;
  flags: Record<string, any>;
  breeds: LabBreed[];
  breedByCode: Map<string, LabBreed>;
  breedById: Map<number, LabBreed>;
  disciplines: LabDiscipline[];
  judges: LabJudge[];
  lethalTriggers: LethalTrigger[];
  /** Every override that was applied, for the run header - so a printed table always says what
   * world it came out of. */
  overrides: Override[];
}

export interface Override {
  path: string;
  from: unknown;
  to: unknown;
}

/**
 * config keys that exist, are seeded and are retuned by migrations, but that NO shipped code path
 * actually reads. Setting one from /admin/config changes nothing in the game, so the lab says so
 * rather than letting an experiment be run against a dead knob.
 *
 * Each entry names what was checked. Re-check when adding to this list: a key belongs here only if
 * grepping src/ finds no read of it outside src/lib/config-cache.ts's own type declaration.
 */
export const UNREAD_CONFIG_KEYS: Record<string, string> = {
  ability_noise_sd:
    'Declared in src/lib/config-cache.ts and retuned by migrations 0179/0191 (6 -> 1), but nothing reads it. ' +
    'Birth noise is drawn ONCE for all fourteen traits by rollEnvironmentalNoise(seed, conformation_noise_sd) ' +
    '(src/engines/conformation/model.ts, called from src/db/horses.ts), so an ability trait\'s birth noise SD is ' +
    'conformation_noise_sd (0.5) today, not 1. Change conformation_noise_sd to move it - which moves conformation too.',
  founding_ability_specialist_potential:
    'Slice 0029 retired the polygenic ability specialist; the specialist is now a Mendelian allele upgrade ' +
    '(applyAbilitySpecialistUpgrade). The key is left in place, unread, rather than spending a migration on it.',
};

let cachedDb: DatabaseSync | null = null;

/** One migrated database per process - applying 189 files takes a moment, and every command in a
 * `compare` run wants the same starting world. Overrides are applied to the READ config afterwards,
 * never written back, so two worlds built from this database can differ freely. */
function migratedDb(): DatabaseSync {
  if (cachedDb) return cachedDb;
  const db = new DatabaseSync(':memory:');
  const dir = join(REPO_ROOT, 'migrations');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    try {
      db.exec(readFileSync(join(dir, file), 'utf8'));
    } catch (err) {
      throw new Error(`migration ${file} failed to apply: ${(err as Error).message}`);
    }
  }
  cachedDb = db;
  return db;
}

function rows<T = any>(db: DatabaseSync, sql: string): T[] {
  return db.prepare(sql).all() as T[];
}

/** Applies one `--set a.b.c=<json>` override to a config object, in place. Returns what it replaced,
 * so the run header can print "was X, now Y" rather than just the new value. */
function applyOverride(target: Record<string, any>, path: string, rawValue: string): Override {
  const segments = path.split('.');
  let node = target;
  for (const segment of segments.slice(0, -1)) {
    if (typeof node[segment] !== 'object' || node[segment] === null) {
      throw new Error(`--set ${path}: "${segment}" is not an object in config`);
    }
    node = node[segment];
  }
  const leaf = segments[segments.length - 1];
  const from = node[leaf];
  let to: unknown;
  try {
    to = JSON.parse(rawValue);
  } catch {
    to = rawValue; // a bare word like `--set founding_quality_band=high`
  }
  node[leaf] = to;
  return { path, from, to };
}

export interface LoadWorldOptions {
  /** `key.path=value` strings, straight off the command line. */
  set?: string[];
}

export function loadWorld(options: LoadWorldOptions = {}): World {
  const db = migratedDb();

  const configRow = db.prepare('SELECT "values" AS v, flags AS f FROM config WHERE id = 1').get() as { v: string; f: string };
  const values = JSON.parse(configRow.v) as Record<string, any>;
  const flags = JSON.parse(configRow.f) as Record<string, any>;

  const breeds: LabBreed[] = rows(db, 'SELECT id, code, name, enabled, ideal_vector, ability_ranges, founding_allele_pool, discipline_aptitudes FROM breeds ORDER BY id').map(
    (r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      enabled: r.enabled === 1,
      ideal: r.ideal_vector ? parseIdealVector(r.ideal_vector) : null,
      abilityRanges: parseAbilityRanges(r.ability_ranges),
      ratchetTraits: ratchetEligibleTraits(parseAbilityRanges(r.ability_ranges)),
      pool: parseAllelePool(r.founding_allele_pool),
      aptitudes: parseDisciplineAptitudes(r.discipline_aptitudes),
    })
  );

  const disciplines: LabDiscipline[] = rows(
    db,
    'SELECT code, name, ability_weights, min_age_game_days, default_noise_sd, requires_gait, enabled FROM disciplines ORDER BY sort_order, id'
  ).map((r) => ({
    code: r.code,
    name: r.name,
    abilityWeightsJson: r.ability_weights,
    minAgeGameDays: r.min_age_game_days,
    defaultNoiseSd: r.default_noise_sd,
    requiresGait: r.requires_gait === 1,
    enabled: r.enabled === 1,
  }));

  const judges: LabJudge[] = rows(db, 'SELECT id, code, name, kind, trait_weights, ability_weights FROM judges ORDER BY id').map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    kind: r.kind,
    traitWeightsJson: r.trait_weights,
    abilityWeightsJson: r.ability_weights,
  }));

  // The same rule src/db/health.ts's getLethalTriggers applies: an enabled, lethal condition with a
  // locus, read through its own trigger blob. A founding horse is never dealt homozygous-affected
  // for one of these (slice 0010 §4.3).
  const lethalTriggers: LethalTrigger[] = rows(
    db,
    `SELECT trigger FROM conditions WHERE enabled = 1 AND severity_class = 'lethal' AND locus_code IS NOT NULL`
  ).map((r) => {
    const trigger = JSON.parse(r.trigger) as { locus: string; mutant: string };
    return { locus: trigger.locus, mutant: trigger.mutant };
  });

  // Slice 0027 is specified and not built, so config has no training_tracks key yet. Injecting the
  // proposed blob HERE - before the override loop below - is what lets --set reach it through the
  // ordinary config path with no special case, and what makes this whole scaffold disappear by
  // itself the day migration 0197 seeds a real one.
  const trainingTracksAreProposed = ensureTrainingTracks(values);

  const world: World = {
    values,
    trainingTracksAreProposed,
    flags,
    breeds,
    breedByCode: new Map(breeds.map((b) => [b.code, b])),
    breedById: new Map(breeds.map((b) => [b.id, b])),
    disciplines,
    judges,
    lethalTriggers,
    overrides: [],
  };

  // Overrides last, so a breed/discipline override reaches an object that already exists.
  for (const entry of options.set ?? []) {
    const eq = entry.indexOf('=');
    if (eq === -1) throw new Error(`--set needs key=value, got "${entry}"`);
    world.overrides.push(applyOverrideTo(world, entry.slice(0, eq), entry.slice(eq + 1)));
  }

  // A ceiling override can reorder which three traits a breed may ratchet, so this is derived
  // AFTER overrides, never carried over from the seeded value.
  for (const breed of world.breeds) breed.ratchetTraits = ratchetEligibleTraits(breed.abilityRanges);

  return world;
}

/**
 * Routes one `--set path=value` to whichever object owns it. config.values is the default and by far
 * the commonest case; the other three prefixes exist because plenty of the game's tuning does NOT
 * live in config - a discipline's noise SD and weights are columns on `disciplines`, and a breed's
 * standard, ability window and aptitudes are columns on `breeds`. An idea about any of those is a
 * migration in the real game, so the lab names them the way the database does:
 *
 *   show_noise_sd=8                                  config.values (the default)
 *   flags.show_auto_create_enabled=true              config.flags
 *   disciplines.barrels.default_noise_sd=1           the disciplines row
 *   breeds.QH.ability.speed.ceiling=98               that breed's ability window
 *   breeds.QH.ideal.shoulder_angle.target=66         that breed's conformation standard
 *   breeds.QH.aptitude.barrels=1.10                  that breed's discipline aptitude
 */
function applyOverrideTo(world: World, path: string, rawValue: string): Override {
  if (path.startsWith('flags.')) return applyOverride(world.flags, path.slice('flags.'.length), rawValue);

  if (path.startsWith('disciplines.')) {
    const [, code, ...rest] = path.split('.');
    const discipline = world.disciplines.find((d) => d.code === code);
    if (!discipline) throw new Error(`--set ${path}: unknown discipline "${code}"`);
    return applyOverride(discipline as any, rest.join('.').replace('default_noise_sd', 'defaultNoiseSd').replace('ability_weights', 'abilityWeightsJson'), rawValue);
  }

  if (path.startsWith('breeds.')) {
    const [, code, section, ...rest] = path.split('.');
    const breed = world.breedByCode.get(code.toUpperCase());
    if (!breed) throw new Error(`--set ${path}: unknown breed "${code}"`);
    if (section === 'ability') return applyOverride(breed.abilityRanges as any, rest.join('.'), rawValue);
    if (section === 'ideal') {
      if (!breed.ideal) throw new Error(`--set ${path}: ${breed.code} has no ideal vector to change`);
      return applyOverride(breed.ideal as any, rest.join('.'), rawValue);
    }
    if (section === 'aptitude') return applyOverride(breed.aptitudes as any, rest.join('.'), rawValue);
    throw new Error(`--set ${path}: after a breed code, use ability, ideal or aptitude`);
  }

  return applyOverride(world.values, path, rawValue);
}

/** The breeds a founding batch / consignment / new NPC target may use - breeds.enabled, the gate
 * src/db/breeds.ts's getBreedsInPlay owns in the game. */
export function breedsInPlay(world: World): LabBreed[] {
  return world.breeds.filter((b) => b.enabled);
}

export function requireBreed(world: World, code: string): LabBreed {
  const breed = world.breedByCode.get(code.toUpperCase());
  if (!breed) {
    throw new Error(`unknown breed "${code}". Known: ${world.breeds.map((b) => b.code).join(', ')}`);
  }
  return breed;
}

export function requireDiscipline(world: World, code: string): LabDiscipline {
  const discipline = world.disciplines.find((d) => d.code === code);
  if (!discipline) {
    throw new Error(`unknown discipline "${code}". Known: ${world.disciplines.map((d) => d.code).join(', ')}`);
  }
  return discipline;
}

/** The band a founding batch is dealt from, resolved the way src/db/founding.ts resolves it: the
 * offer's own band, defaulting to config's founding_quality_band. */
export function bandConfig(world: World, band: string): { pairs: [number, number][]; ability_one_chance: number; ability_specs: any[] } {
  const bands = world.values.quality_bands as Record<string, any>;
  const resolved = bands[band];
  if (!resolved) throw new Error(`unknown quality band "${band}". Known: ${Object.keys(bands).join(', ')}`);
  return resolved;
}
