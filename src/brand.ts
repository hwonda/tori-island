// Service name and Korean particle helper. Change BRAND here to rename the app everywhere
// (HTML title/meta via vite.config.ts, signs, notices).
export const BRAND = "도토리섬";
export const BRAND_DESC = "취업 준비, 함께해 봐요. 도토리 모으듯 집중 시간을 차곡차곡 쌓는 작은 섬이에요.";

/** josa("도토리섬", "을/를") → "도토리섬을", josa("서재", "으로/로") → "서재로" */
export function josa(word: string, pair: string): string {
  const [withFinal, without] = pair.includes("/") ? pair.split("/") : [pair, pair];
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  const hasFinal = c >= 0 && c <= 11171 && c % 28 !== 0;
  const isRieul = c >= 0 && c % 28 === 8;
  if (pair === "으로/로") return word + (hasFinal && !isRieul ? "으로" : "로");
  return word + (hasFinal ? withFinal : without);
}
