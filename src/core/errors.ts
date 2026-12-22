export type ErrorCode =
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'DIET_CONFLICT'
  | 'ALLERGEN_CONFLICT'
  | 'RESTAURANT_CLOSED'
  | 'OUT_OF_CITY'
  | 'OTHER_RESTAURANT_IN_CART'
  | 'CART_EMPTY'
  | 'CONFIRMATION_INVALID'
  | 'CONFIRMATION_EXPIRED'
  | 'CONFIRMATION_USED'
  | 'CART_CHANGED'
  | 'ACK_REQUIRED'
  | 'OVER_MAX_TOTAL'
  | 'NOT_CANCELLABLE'
  | 'EMAIL_TAKEN';

/** A broken business rule. REST and MCP adapters turn this into a response; `hint` says how to fix it. */
export class DomainError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public hint?: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
