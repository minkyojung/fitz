/** A model's id as a person says it, for when Claude Code has not yet said what it calls it (its own names come with
 *  the models it offers): claude-opus-5-5 is Opus 5.5, claude-haiku-4-5-20251001 Haiku 4.5. An id not of that shape is
 *  said as it is. Tested in model-name.test.ts. */
export function modelName(id: string): string {
  const parts = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id)
  if (!parts) return id
  const [, family, major, minor] = parts
  return `${family!.charAt(0).toUpperCase()}${family!.slice(1)} ${major}${minor ? `.${minor}` : ""}`
}
