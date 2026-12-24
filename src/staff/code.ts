const AUTO_CODE_DIGITS = 4

/** Дараагийн код: ажлаас гарсныг ч тооцож хамгийн их + 1 (`Z0009` → `Z0010`, 9999-ийн дараа 5 орон) */
export function nextAutoCode(prefix: string, existing: readonly string[]): string {
  const re = new RegExp(`^${prefix}(\\d{${AUTO_CODE_DIGITS},})$`)
  let max = 0
  for (const c of existing) {
    const m = re.exec(c)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `${prefix}${String(max + 1).padStart(AUTO_CODE_DIGITS, '0')}`
}
