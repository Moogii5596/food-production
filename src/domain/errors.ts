/** Хэрэглэгчид харуулах дүрмийн алдаа */
export class RuleError extends Error {}
export const fail = (message: string): never => { throw new RuleError(message) }
export const need = <T>(value: T | null | undefined, message: string): T => value ?? fail(message)
export const positive = (n: number, label: string) => { if (!Number.isFinite(n) || n <= 0) fail(`${label}: 0-ээс их тоо оруулна уу`) }
export const nonNegative = (n: number, label: string) => { if (!Number.isFinite(n) || n < 0) fail(`${label}: 0 ба түүнээс их тоо оруулна уу`) }
