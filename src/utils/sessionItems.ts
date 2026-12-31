/**
 * What a session is made of. All of it is stored as exercises: section headers ("Warm-up") only
 * divide the list, and lessons are a coach's video or text that the athlete ticks off.
 */
interface Item {
  is_section_header?: boolean | null
  is_lesson?: boolean | null
}

export const isExercise = (e: Item) => !e.is_section_header && !e.is_lesson

export function countItems(items: Item[] | null | undefined): { exercises: number; lessons: number } {
  const list = items ?? []
  return { exercises: list.filter(isExercise).length, lessons: list.filter(e => e.is_lesson).length }
}

/** "5 exercises, 1 lesson". Lessons are only mentioned when there are some. */
export function describeItems(items: Item[] | null | undefined): string {
  const { exercises, lessons } = countItems(items)
  return [
    (exercises || !lessons) && `${exercises} exercise${exercises === 1 ? '' : 's'}`,
    lessons && `${lessons} lesson${lessons === 1 ? '' : 's'}`,
  ].filter(Boolean).join(', ')
}

/** Rows for a copy of a workout: everything about each exercise except whose it is. */
export function copyExercises(exercises: object[], workoutId: string): Record<string, unknown>[] {
  const rows = exercises as Record<string, unknown>[]
  return rows.map(({ id: _id, ...ex }) => ({ ...ex, workout_id: workoutId }))
}
