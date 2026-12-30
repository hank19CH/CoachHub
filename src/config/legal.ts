/**
 * Used by the terms and privacy pages. Both show a "draft" notice until operator and contactEmail are set.
 * To be confirmed by the owner, ideally with a lawyer, before anyone outside testing signs up.
 */
export const legal = {
  appName: 'CoachHub',
  /** Legal name of the person or company running the service */
  operator: '',
  /** Where people send privacy questions and requests */
  contactEmail: '',
  updated: '30 December 2026',
}
export const legalIsDraft = !legal.operator || !legal.contactEmail
