export interface Threaded { id: string; parent_id: string | null }

/**
 * Groups comments one level deep: each first comment with every reply below it, in the order given.
 * A reply whose parent isn't there (deleted, or from someone blocked) is left out.
 */
export function threadComments<T extends Threaded>(comments: T[]): { comment: T; replies: T[] }[] {
  const byId = new Map(comments.map(c => [c.id, c]))
  const threads = new Map(comments.filter(c => !c.parent_id).map(c => [c.id, { comment: c, replies: [] as T[] }]))
  for (const reply of comments) {
    let root: T | undefined = reply
    while (root?.parent_id) root = byId.get(root.parent_id)
    if (root && root !== reply) threads.get(root.id)!.replies.push(reply)
  }
  return [...threads.values()]
}
