/** What a post can be about, and what a person can say they are into. Values are stored; labels can change. */
export const TOPICS = [
  { value: 'track-and-field', label: 'Track and field', group: 'Sport' },
  { value: 'running', label: 'Running', group: 'Sport' },
  { value: 'strength', label: 'Strength training', group: 'Sport' },
  { value: 'crossfit-hyrox', label: 'CrossFit and HYROX', group: 'Sport' },
  { value: 'soccer', label: 'Soccer', group: 'Sport' },
  { value: 'american-football', label: 'American football', group: 'Sport' },
  { value: 'rugby', label: 'Rugby', group: 'Sport' },
  { value: 'afl', label: 'Aussie rules', group: 'Sport' },
  { value: 'basketball', label: 'Basketball', group: 'Sport' },
  { value: 'netball', label: 'Netball', group: 'Sport' },
  { value: 'cricket', label: 'Cricket', group: 'Sport' },
  { value: 'baseball', label: 'Baseball and softball', group: 'Sport' },
  { value: 'hockey', label: 'Hockey', group: 'Sport' },
  { value: 'racket', label: 'Tennis and racket sports', group: 'Sport' },
  { value: 'golf', label: 'Golf', group: 'Sport' },
  { value: 'cycling', label: 'Cycling', group: 'Sport' },
  { value: 'swimming', label: 'Swimming', group: 'Sport' },
  { value: 'triathlon', label: 'Triathlon', group: 'Sport' },
  { value: 'combat', label: 'Combat sports', group: 'Sport' },
  { value: 'winter', label: 'Winter sports', group: 'Sport' },
  { value: 'coaching', label: 'Coaching', group: 'Everything else' },
  { value: 'health', label: 'Health and recovery', group: 'Everything else' },
  { value: 'food', label: 'Food', group: 'Everything else' },
  { value: 'travel', label: 'Travel', group: 'Everything else' },
  { value: 'news', label: 'News', group: 'Everything else' },
  { value: 'gear', label: 'Gear and kit', group: 'Everything else' },
  { value: 'music', label: 'Music', group: 'Everything else' },
  { value: 'life', label: 'Everyday life', group: 'Everything else' },
] as const

export const TOPIC_GROUPS = ['Sport', 'Everything else'] as const

export function topicLabel(value: string | null | undefined): string | null {
  return TOPICS.find(t => t.value === value)?.label ?? null
}
