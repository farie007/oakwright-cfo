import { revenueBands, trades } from './lead-options'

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
 * How unusual each letter pair is, from 0 (common) to 9 (almost never). One row per first
 * letter, one column per second letter (end of word, then a to z). Generated from an English
 * dictionary plus common first names and surnames from around the world.
 */
const PAIR_RARITY = [
  '933333433344433325323344665', // start of word
  '363334545464232637232455656', // a
  '424552675258266269245367959', // b
  '229462962393387297353399948', // c
  '126742655268354276356355946', // d
  '235334546466332446223455456', // e
  '327872377298277289363297949', // f
  '226862743298353379256396939', // g
  '226772677298444269354385929', // h
  '434234447675342347423548674', // i
  '328371997284887289798298979', // j
  '225662573255354369445484949', // k
  '226542557296255259754356929', // l
  '223572686296635239766377939', // m
  '235332425264554356532456856', // n
  '444335535465332437233344556', // o
  '426782782298365249243396949', // p
  '689997999399999899999039999', // q
  '224442545265444248443456935', // r
  '236372673274434335622375946', // s
  '226582672288466279254485936', // t
  '433344547484232538223866655', // u
  '429991999199898399789489959', // v
  '315652563295453269445496957', // w
  '226373574298567336752386938', // x
  '135444646597333439434576696', // y
  '227671843398584289774384934', // z
]

/**
 * Average letter-pair rarity. Real names and sentences sit around 2 to 3.5, keyboard mashing
 * around 4 to 6. Returns 0 when there are too few Latin letters to judge.
 */
export function gibberishScore(value: string): number {
  const plain = value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const words = plain.match(/[a-z]+/g) ?? []
  if (words.join('').length < 6) return 0

  let total = 0
  let pairs = 0
  for (const word of words) {
    const codes = [0, ...Array.from(word, (c) => c.charCodeAt(0) - 96), 0]
    for (let i = 1; i < codes.length; i++) {
      total += Number(PAIR_RARITY[codes[i - 1]][codes[i]])
      pairs++
    }
  }
  return total / pairs
}

/** At or above this, text is probably gibberish. Some real names reach it, so it only flags. */
const GIBBERISH_LIKELY = 3.7
/** At or above this, a name or message is blocked by itself. No real one tested reached it. */
const GIBBERISH_CERTAIN = 4.2

/** Throwaway names. Matched against the whole name, so "Tess Testa" is fine. */
const JUNK_NAME = /^(test(ing|er)?|spam|asdf\w*|qwert\w*|abc|xyz|none|n\/?a|admin|user|(.)\3{2,})(\s+(test(ing|er)?|asdf\w*|qwert\w*))?$/i

/** Sales pitches that get sent to every contact form. None of these are things a contractor asks a CFO. */
const PITCH =
  /\b(seo (services?|expert|agency|package)|back ?links?|guest post|first page of google|rank(ing)? (higher|#?1)|web ?site (redesign|traffic)|web design services|crypto|bitcoin|casino|viagra|cialis|porn|escorts?|explainer video|e-?mail list)\b/i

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

  const nameScore = gibberishScore(text('Name'))
  if (nameScore >= GIBBERISH_LIKELY) {
    // Short names score erratically, so they are never blocked on this alone.
    const certain = nameScore >= GIBBERISH_CERTAIN && text('Name').length >= 8
    add(certain ? 3 : 2, 'name looks like keyboard mashing')
  }
  const messageScore = gibberishScore(text('Message'))
  if (messageScore >= GIBBERISH_LIKELY) {
    add(messageScore >= GIBBERISH_CERTAIN ? 3 : 2, 'message looks like keyboard mashing')
  }
  if (JUNK_NAME.test(text('Name'))) add(3, 'throwaway name')

  // One link is fine, people share their own site. Names never have one.
  const links = text('Message').match(/(https?:\/\/|www\.)\S+/gi)?.length ?? 0
  if (/https?:|www\.|<a\s|\[url/i.test(text('Name'))) add(3, 'link in name')
  if (/<a\s|\[url/i.test(text('Message'))) add(3, 'link code in message')
  else if (links >= 2) add(2, 'several links in message')
  if (PITCH.test(text('Message'))) add(2, 'message reads like a sales pitch')

  // The form only offers these choices, so anything else was sent by a script.
  if (!trades.includes(text('Industry')) || !revenueBands.includes(text('Revenue'))) {
    add(3, 'answer is not one of the dropdown choices')
  }

  // Could be a real person leaving a callback number, so this only flags by itself.
  if (/^\d{6,}$/.test(text('Message'))) add(2, 'message is only digits')

  // The form always sends its timer, so a lead without one most likely skipped the page.
  if (typeof lead.fillMs !== 'number') add(2, 'sent without using the form')
  else if (lead.fillMs < MIN_FILL_MS) add(2, 'form filled in too fast')

  return { action: score >= 3 ? 'block' : score >= 2 ? 'flag' : 'ok', reasons }
}
