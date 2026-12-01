export const CODE_WINDOW_S = 15;

const DIGIT_WORDS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  शून्य: '0', ज़ीरो: '0', जीरो: '0', एक: '1', दो: '2', तीन: '3', चार: '4',
  पांच: '5', पाँच: '5', छह: '6', छः: '6', छे: '6', सात: '7', आठ: '8', नौ: '9',
  ಸೊನ್ನೆ: '0', ಒಂದು: '1', ಎರಡು: '2', ಮೂರು: '3', ನಾಲ್ಕು: '4',
  ಐದು: '5', ಆರು: '6', ಏಳು: '7', ಎಂಟು: '8', ಒಂಬತ್ತು: '9',
};

const DEVANAGARI_ZERO = 0x0966;
const KANNADA_ZERO = 0x0ce6;

function toAsciiDigits(s: string): string {
  return s.replace(/[०-९೦-೯]/g, (d) => {
    const cp = d.codePointAt(0)!;
    return String(cp - (cp >= KANNADA_ZERO ? KANNADA_ZERO : DEVANAGARI_ZERO));
  });
}

export type Word = { text: string; start: number };

// '' means punctuation only, null means a word that is not a number.
function digitsOf(token: string): string | null {
  const t = toAsciiDigits(token.toLowerCase()).replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  if (t === '') return '';
  if (/^\d+$/.test(t)) return t;
  return DIGIT_WORDS[t] ?? null;
}

// Only four adjacent digits count, so a long stream of numbers cannot match by chance.
export function codeSpoken(words: Word[], code: string): boolean {
  let run = '';
  for (const w of words) {
    if (w.start > CODE_WINDOW_S) break;
    const d = digitsOf(w.text);
    if (d === '') continue;
    run = d === null ? '' : run + d;
    if (run.includes(code)) return true;
  }
  return false;
}
