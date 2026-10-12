import type { ar } from "./ar.ts"

/** Same nested shape as the Arabic catalog, with any string values. */
type Shape<T> = { [K in keyof T]: T[K] extends string ? string : Shape<T[K]> }

export type Messages = Shape<typeof ar>

/** Every dot path that leads to a string, e.g. "nav.dashboard". */
type Paths<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Paths<T[K], `${Prefix}${K}.`>
}[keyof T & string]

export type MessageKey = Paths<Messages>
