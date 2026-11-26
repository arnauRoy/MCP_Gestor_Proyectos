export abstract class DomainError extends Error {
  abstract readonly code: string;//obliga a las herencias a implementarlo
    //readonly no deja modificarlo
  constructor(message: string) {
    super(message);
    this.name = new.target.name;//nos da el nombre de la clase que se esta instanciandoo
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class NotFoundError extends DomainError {
  readonly code = 'NOT_FOUND';
}

export class VersionConflictError extends DomainError {
  readonly code = 'VERSION_CONFLICT';
}

export class ValidationError extends DomainError {
  readonly code = 'VALIDATION_ERROR';
}