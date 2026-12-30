import { formatPbValue } from './setResults'

/** Something an athlete did that is worth a post (get_share_moments in the database). */
export interface ShareMoment {
  key: string
  kind: 'pb' | 'sessions' | 'block'
  name: string | null
  pb_type: 'weight' | 'reps' | 'time' | 'distance' | null
  value: number
  happened_at: string
}

export function momentTitle(m: ShareMoment): string {
  switch (m.kind) {
    case 'pb': return `New best: ${m.name}, ${formatPbValue(m.pb_type!, Number(m.value))}`
    case 'sessions': return `${m.value} sessions done`
    case 'block': return `You finished ${m.name}`
  }
}

/** A starting point the athlete can rewrite before posting. */
export function momentCaption(m: ShareMoment): string {
  switch (m.kind) {
    case 'pb': return `New personal best: ${m.name}, ${formatPbValue(m.pb_type!, Number(m.value))}.`
    case 'sessions': return `${m.value} training sessions done.`
    case 'block': return `Training block finished: ${m.name}. Every session done.`
  }
}
