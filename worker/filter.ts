// Minimal profanity filter. Matches ignore spaces/punctuation inserted between letters
// ("시 발", "ㅅ.ㅂ") and are replaced with "♡" of the same length. Extend WORDS as needed,
// or set the BANNED_WORDS var (comma separated) in wrangler.jsonc to add more without a deploy of code.
const WORDS = [
  "시발", "씨발", "씨바", "ㅅㅂ", "ㅆㅂ", "병신", "븅신", "ㅂㅅ", "좆", "존나", "졸라", "ㅈㄴ",
  "개새끼", "개새기", "ㅅㄲ", "미친놈", "미친년", "미친새", "닥쳐", "꺼져", "지랄", "ㅈㄹ",
  "엠창", "느금", "니애미", "니애비", "애비없", "창녀", "걸레년", "썅", "쌍년", "fuck", "shit", "bitch",
];

const SEP = "[\\s._\\-·,~!*]*";
const esc = (c: string): string => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

let cacheKey: string | null = null;
let cacheRe: RegExp | null = null;
function regex(extra?: string): RegExp {
  const key = extra || "";
  if (key === cacheKey && cacheRe) return cacheRe;
  const list = [...WORDS, ...key.split(",").map((w) => w.trim()).filter(Boolean)];
  const parts = list.map((w) => [...w].map(esc).join(SEP));
  cacheKey = key;
  cacheRe = new RegExp(`(${parts.join("|")})`, "gi");
  return cacheRe;
}

export function clean(text: string, extra?: string): string {
  if (!text) return text;
  return text.replace(regex(extra), (m) => "♡".repeat([...m.replace(/[\s._\-·,~!*]/g, "")].length));
}
