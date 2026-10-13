/**
 * Domain errors carry an i18n message key (e.g. "errors.sachetType.duplicateCode") instead of
 * prose, so the UI can translate them. Keys are plain strings here; the web layer types them.
 */
export class DomainError extends Error {
  constructor(readonly key: string) {
    super(key)
    this.name = new.target.name
  }
}

/** Per-field problems: field name → message key. */
export class ValidationError extends DomainError {
  constructor(
    readonly fieldErrors: Record<string, string>,
    readonly params?: Record<string, string | number>,
  ) {
    super("errors.validation")
  }
}

export class ConflictError extends DomainError {}

export class NotFoundError extends DomainError {}

export class UnauthenticatedError extends DomainError {
  constructor() {
    super("errors.unauthenticated")
  }
}
