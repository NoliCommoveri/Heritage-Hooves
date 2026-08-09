// Slice 0027 §2.1: which programme trains for which class, and which track a programme belongs to.
// Pure, no database access (CLAUDE.md §5.1) - two tiny lookup functions, but they are the whole of
// decisions 1 and 5's enforcement (§2.1's own words): nothing else may restate this mapping.

/** Mirrors show_classes.class_type (src/db/shows.ts's ShowClassRow) - defined locally rather than
 * imported, the same discipline engines/showing/eligibility.ts's ShowRank/ClassRank already follow,
 * so this file stays free of any import into the db layer. */
export type ShowClassType = 'breed_conformation' | 'discipline' | 'young_conformation' | 'ability_test';

/** A `horse_training`/`training_programmes` key: 'groundwork', or 'saddle:<discipline_code>'. Never
 * a separate `track` column anywhere - the track is always read back out of this string (trackOf,
 * below), so nothing can disagree with it. */
export type ProgrammeCode = string;

export type TrainingTrack = 'groundwork' | 'in_saddle';

/**
 * §2.1's table, exactly. `null` means "no training reaches this class, ever" - decision 1's whole
 * enforcement: an ability_test measures what a horse inherited and leaves a permanent word behind
 * (horse_ability_words), and a trained horse must not leave a word its genetics did not earn. There
 * is deliberately no second place that has to remember to exclude ability_test - this is the only
 * place, and every caller (judgeOneClass, the /train route's discipline-enabled check) goes through
 * it rather than re-deriving the mapping.
 */
export function trainingProgrammeForClass(classType: ShowClassType, disciplineCode: string | null): ProgrammeCode | null {
  switch (classType) {
    case 'breed_conformation':
    case 'young_conformation':
      return 'groundwork';
    case 'discipline':
      return `saddle:${String(disciplineCode)}`;
    case 'ability_test':
      return null;
  }
}

/**
 * The prefix, and nothing else (§2.1). Throws on a code shaped like neither prefix - a
 * programme_code with no track is a data-integrity bug, not a case to handle gracefully, since every
 * writer of this column goes through trainingProgrammeForClass or the literal 'groundwork' above.
 */
export function trackOf(programmeCode: ProgrammeCode): TrainingTrack {
  if (programmeCode === 'groundwork') return 'groundwork';
  if (programmeCode.startsWith('saddle:')) return 'in_saddle';
  throw new Error(`trackOf: "${programmeCode}" is not a recognised programme code`);
}
