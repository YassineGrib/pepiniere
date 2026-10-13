import { ValidationError } from "../errors.ts"

/**
 * Executes a function and returns its ValidationError fieldErrors.
 * Throws an Error if no ValidationError was thrown.
 */
export function fieldErrorsOf(fn: () => unknown): Record<string, string> {
  try {
    fn()
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected ValidationError")
}

/**
 * Executes a function and returns the caught ValidationError instance.
 * Throws an Error if no ValidationError was thrown.
 */
export function validationErrorOf(fn: () => unknown): ValidationError {
  try {
    fn()
  } catch (error) {
    if (error instanceof ValidationError) return error
    throw error
  }
  throw new Error("expected ValidationError")
}
