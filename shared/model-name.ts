/** A model's id as a person says it: claude-opus-5-5 is Opus 5.5, claude-haiku-4-5-20251001 Haiku 4.5, and a mark
 *  after it — claude-fable-5-2[1m], the long context — is left out of the name. Claude Code's own names for the models
 *  the app starts it with leave the version out ("Opus"), so the app names them from their ids, the same on the
 *  server and the page. An id not of that shape is said as it is. Tested in server/agent/models.test.ts. */
export function modelName(id: string): string {
  const parts = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[[^\]]*\])?$/.exec(id)
  if (!parts) return id
  const [, family, major, minor] = parts
  return `${family!.charAt(0).toUpperCase()}${family!.slice(1)} ${major}${minor ? `.${minor}` : ""}`
}
