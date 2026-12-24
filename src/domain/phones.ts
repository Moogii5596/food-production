/** 8 орон эсвэл +8…15 орон */
const PHONE_RE = /^(\+\d{8,15}|\d{8})$/
export const EXTRA_PHONES_MAX = 10
export const compactPhone = (s: string) => s.replace(/[\s\-()]/g, '')

/** Нэг талбарт таслал, мөр шилжилт, зайгаар олон дугаар */
export function splitPhones(text: string | null | undefined): string[] {
  return (text ?? '')
    .split(/[,;/\n\r]+|\s{2,}|\s(?=\+?\d{8})/)
    .map(compactPhone)
    .filter(Boolean)
}

/** Буруу дугааруудыг буцаана (хоосон = бүгд зөв) */
export const invalidPhones = (list: readonly string[]) => list.filter((p) => !PHONE_RE.test(p))

/** Давхардал, үндсэн дугаартай давхцахыг хасна (дараалал хадгална) */
export function normalizeExtraPhones(list: readonly string[], primary: string | null | undefined): string[] {
  const seen = new Set<string>(primary ? [compactPhone(primary)] : [])
  const out: string[] = []
  for (const raw of list) {
    const p = compactPhone(raw)
    if (!p || seen.has(p)) continue
    seen.add(p)
    out.push(p)
  }
  return out
}
