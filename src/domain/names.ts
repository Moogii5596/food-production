export interface EmployeeNames {
  lastName: string | null
  firstName: string
}

const clean = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ')
export const orNull = (s: string | null | undefined) => clean(s) || null
export const cleanName = clean

/** Нэрийг харьцуулах хэлбэр: илүү зай, том жижиг үсгийг үл тооно */
export const normalizeName = (value: string) => clean(value).toLowerCase()

/** «овог нэр» */
export const fullName = (n: EmployeeNames) => [n.lastName, n.firstName].filter(Boolean).join(' ')
