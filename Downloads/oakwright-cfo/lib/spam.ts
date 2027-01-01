/** Hidden form field. People never see it, so anything in it came from a bot. */
export const HONEYPOT_FIELD = 'oak_ref_note'

/** Nobody types a name, email and phone and picks two dropdowns faster than this. */
const MIN_FILL_MS = 3000

export type SpamVerdict = {
  /** block: don't email. flag: email, marked as possible spam. ok: email as normal. */
  action: 'ok' | 'flag' | 'block'
  reasons: string[]
}

/**
 * Scores random strings such as "aVlptBGWlhcFmlszJ": one long word with capitals
 * scattered through it. 3 = certain, 2 = borderline, 0 = fine.
 * Borderline only flags by itself, because "JohnSmithHVACInc" looks similar.
 */
export function randomLettersScore(value: string): 0 | 2 | 3 {
  const word = value.trim()
  if (!/^[A-Za-z]{10,}$/.test(word)) return 0

  const jumps = word.match(/[a-z][A-Z]/g)?.length ?? 0
  if (jumps >= 4) return 3
  if (jumps >= 2 && /[a-z][A-Z]{2,}[a-z]/.test(word)) return 2
  return 0
}

/**
 * Scores keyboard mashing such as "fsjhdjhksjihusb" by its longest run of consonants.
 * 3 = certain, 2 = borderline, 0 = fine. Real names reach 7 ("Hirschsprung"), so 6 and 7
 * only flag. Y counts as a vowel, and accents are stripped first.
 */
export function mashingScore(value: string): 0 | 2 | 3 {
  const plain = value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const runs = plain.match(/[bcdfghjklmnpqrstvwxz]+/g) ?? []
  const longest = Math.max(0, ...runs.map((run) => run.length))
  return longest >= 8 ? 3 : longest >= 6 ? 2 : 0
}

export function checkSpam(lead: Record<string, unknown>): SpamVerdict {
  const text = (key: string) => String(lead[key] ?? '').trim()
  const reasons: string[] = []
  let score = 0

  const add = (points: number, reason: string) => {
    if (points === 0) return
    score += points
    reasons.push(reason)
  }

  if (text(HONEYPOT_FIELD)) add(3, 'hidden field filled in')
  add(randomLettersScore(text('Name')), 'name looks like random letters')
  add(randomLettersScore(text('Message')), 'message looks like random letters')

  add(mashingScore(text('Name')), 'name looks like keyboard mashing')
  // Messages can hold part numbers or abbreviations, so mashing there only flags by itself.
  if (mashingScore(text('Message'))) add(2, 'message looks like keyboard mashing')

  // Could be a real person leaving a callback number, so this only flags by itself.
  if (/^\d{6,}$/.test(text('Message'))) add(2, 'message is only digits')

  // Missing on pages loaded before this shipped, so absence is not held against anyone.
  if (typeof lead.fillMs === 'number' && lead.fillMs < MIN_FILL_MS) add(2, 'form filled in too fast')

  return { action: score >= 3 ? 'block' : score >= 2 ? 'flag' : 'ok', reasons }
}
