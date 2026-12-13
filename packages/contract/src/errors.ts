/** API error codes. Keep in sync with ../error-codes.json (checked by scripts/validate-contract.mjs). */
export type ErrorCode =
  | 'INVALID_REQUEST'
  | 'MESSAGE_TOO_LONG'
  | 'UNAUTHENTICATED'
  | 'INSUFFICIENT_CREDITS'
  | 'TURNSTILE_REQUIRED'
  | 'TURNSTILE_FAILED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'TRIP_VERSION_CONFLICT'
  | 'FLIGHT_NOT_LOCKED'
  | 'STAYS_NOT_CONFIRMED'
  | 'CONFIRMATION_REQUIRED'
  | 'TRIP_EXPIRED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_DESTINATION'
  | 'DATE_IN_PAST'
  | 'NIGHTS_OUT_OF_RANGE'
  | 'PLAN_VALIDATION_FAILED'
  | 'RATE_LIMITED'
  | 'INTERNAL'
  | 'PROVIDER_UNAVAILABLE'
  | 'DAILY_CAP_REACHED'
  | 'LLM_DISABLED';

export interface ApiError {
  error: {
    code: ErrorCode;
    message: string;
    /** extra data, e.g. a CreditEstimate for CONFIRMATION_REQUIRED or INSUFFICIENT_CREDITS */
    details?: Record<string, unknown>;
    /** seconds, for RATE_LIMITED and retryable provider errors */
    retry_after_s?: number;
  };
}
