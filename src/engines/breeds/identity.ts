// Breed identity that lives on the `breeds` row: `discipline_aptitudes` (migrations 0143/0144),
// read by the discipline scorer. Pure, no database access (CLAUDE.md §5.1) - the caller reads the
// breed row and hands the JSON here.
//
// This file used to also hold `ability_bias` (migrations 0141/0142) - a probability offset to the
// founding generator's polygenic draw, retired whole by slice 0029 §2.2 in favour of
// breeds.ability_ranges (src/engines/breeds/abilityRange.ts), a hard floor/ceiling rather than a
// tendency. `parseAbilityBias`/`biasedOneChance`/`AbilityBias` are gone; the `ability_bias` column
// itself stays (zeroed by migration 0192) but nothing in this codebase reads it any more.

// ---------------------------------------------------------------------------
// discipline_aptitudes - what a breed is suited to today
// ---------------------------------------------------------------------------

/** Multipliers keyed by disciplines.code. Centred on 1.0. */
export type DisciplineAptitudes = Record<string, number>;

interface StoredDisciplineAptitudes {
  v: number;
  disciplines: Record<string, number>;
}

/** No opinion. Returned for a crossbred horse, a horse with no breed, a breed with no aptitudes
 * decided, or a discipline the breed's JSON does not mention. Deliberately 1.0 and not 0 - this
 * follows scoreAbilityEntry's `judgeWeights` rule ("no opinion"), not its `weights` rule ("does not
 * count at all"), and confusing the two would score an unmodified horse at nothing. */
export const NEUTRAL_APTITUDE = 1.0;

export function parseDisciplineAptitudes(json: string | null): DisciplineAptitudes {
  if (json === null) return {};
  return (JSON.parse(json) as StoredDisciplineAptitudes).disciplines;
}

/**
 * The multiplier for one horse in one discipline class.
 *
 * A crossbred horse always reads NEUTRAL_APTITUDE regardless of what breed_id it carries. That is
 * a real decision, not a fallback: `horses.breed_id` on a cross names the registry it competes
 * under (a Paint's breed_id IS the Quarter Horse's - overview §4a, and checkEligibility leans on
 * exactly that), so honouring it here would hand a half-Warmblood cross the full Quarter Horse
 * barrel bonus. A cross has no single breed to be suited to, and 1.0 says so.
 */
export function aptitudeFor(aptitudes: DisciplineAptitudes, disciplineCode: string | null, isCross: boolean): number {
  if (isCross || disciplineCode === null) return NEUTRAL_APTITUDE;
  const value = aptitudes[disciplineCode];
  return typeof value === 'number' && Number.isFinite(value) ? value : NEUTRAL_APTITUDE;
}
