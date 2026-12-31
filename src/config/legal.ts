/**
 * Used by the terms and privacy pages. Both show a "draft" notice until operator and contactEmail are set.
 * To be confirmed by the owner, ideally with a lawyer, before anyone outside testing signs up.
 */
export const legal = {
  appName: 'CoachHub',
  /** Legal name of the company running the service. May change once the final company is set up: change it here only. */
  operator: 'Bright Onyx Holdings LLC',
  /** Where people send privacy questions and requests */
  contactEmail: '',
  updated: '31 December 2026',
}
export const legalIsDraft = !legal.operator || !legal.contactEmail
