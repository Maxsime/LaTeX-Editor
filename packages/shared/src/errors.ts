import * as z from 'zod/mini';

/**
 * Stable machine-readable error codes. Clients map them to translated messages;
 * renaming a code is a breaking API change.
 */
export const errorCodes = [
  'BAD_REQUEST',
  'VALIDATION_FAILED',
  'INVALID_PATTERN',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'NO_MAIN_FILE',
  'NO_SYNCTEX',
  'USER_NOT_FOUND',
  'ALREADY_MEMBER',
  'LINK_INVALID',
  'OWNER_CANNOT_LEAVE',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'IDENTIFIER_INVALID',
  'REFERENCE_NOT_FOUND',
  'SECRETS_UNAVAILABLE',
  'SERVICE_UNAVAILABLE',
  'AI_DISABLED',
  'AI_NOT_CONFIGURED',
  'AI_AUTH_FAILED',
  'AI_RATE_LIMITED',
  'AI_UNAVAILABLE',
  'AI_BAD_RESPONSE',
  'AI_NO_VISION',
  'AI_ENDPOINT_FORBIDDEN',
  'AI_NO_TOOLS',
  'AI_AGENT_LIMIT',
  'AI_TRUNCATED',
  'AI_REFUSED',
  'UNKNOWN_CITATION',
  'QUOTA_STORAGE_EXCEEDED',
  'QUOTA_COMPILE_EXCEEDED',
  'LAST_ADMIN',
  'OIDC_NOT_CONFIGURED',
  'OIDC_FAILED',
  'OIDC_EMAIL_UNVERIFIED',
  'OIDC_SIGNUP_CLOSED',
  'FILE_READ_ONLY',
  'LINKS_DISABLED',
  'LINK_ADDRESS_REFUSED',
  'LINK_FETCH_FAILED',
  'MAIL_DISABLED',
  'RESET_TOKEN_INVALID',
  'PASSWORD_INCORRECT',
  'PASSWORD_NOT_SET',
  'REMOTE_NOT_CONFIGURED',
  'REMOTE_URL_REFUSED',
  'REMOTE_AUTH_FAILED',
  'REMOTE_UNREACHABLE',
  'REMOTE_BRANCH_NOT_FOUND',
  'REMOTE_AHEAD',
  'REMOTE_REJECTED',
  'INTERNAL_ERROR',
] as const;
export const errorCode = z.enum(errorCodes);
export type ErrorCode = z.infer<typeof errorCode>;

/** Body of every non-2xx API response. */
export const apiErrorBody = z.object({
  error: z.object({
    code: errorCode,
    /** i18n key resolved by the client, e.g. `errors.NOT_FOUND`. */
    messageKey: z.string(),
    requestId: z.optional(z.string()),
    /** Field-level validation issues, only for `VALIDATION_FAILED`. */
    fields: z.optional(z.array(z.object({ path: z.string(), messageKey: z.string() }))),
  }),
});
export type ApiErrorBody = z.infer<typeof apiErrorBody>;

const statusByCode: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  VALIDATION_FAILED: 400,
  INVALID_PATTERN: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  NO_MAIN_FILE: 422,
  NO_SYNCTEX: 409,
  USER_NOT_FOUND: 404,
  ALREADY_MEMBER: 409,
  LINK_INVALID: 404,
  OWNER_CANNOT_LEAVE: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  IDENTIFIER_INVALID: 400,
  REFERENCE_NOT_FOUND: 404,
  SECRETS_UNAVAILABLE: 503,
  SERVICE_UNAVAILABLE: 503,
  AI_DISABLED: 403,
  AI_NOT_CONFIGURED: 409,
  AI_AUTH_FAILED: 502,
  AI_RATE_LIMITED: 429,
  AI_UNAVAILABLE: 503,
  AI_BAD_RESPONSE: 502,
  AI_NO_VISION: 422,
  AI_ENDPOINT_FORBIDDEN: 403,
  AI_NO_TOOLS: 422,
  // Only sent in the stream, once the work done so far has been submitted.
  AI_AGENT_LIMIT: 409,
  // Only sent in the stream: the answer was cut short, nothing is proposed from it.
  AI_TRUNCATED: 409,
  // Only sent in the stream: the provider declined, nothing is proposed from a partial answer.
  AI_REFUSED: 409,
  UNKNOWN_CITATION: 422,
  QUOTA_STORAGE_EXCEEDED: 413,
  QUOTA_COMPILE_EXCEEDED: 429,
  LAST_ADMIN: 409,
  OIDC_NOT_CONFIGURED: 404,
  OIDC_FAILED: 400,
  OIDC_EMAIL_UNVERIFIED: 403,
  OIDC_SIGNUP_CLOSED: 403,
  FILE_READ_ONLY: 409,
  LINKS_DISABLED: 403,
  LINK_ADDRESS_REFUSED: 400,
  LINK_FETCH_FAILED: 502,
  MAIL_DISABLED: 404,
  RESET_TOKEN_INVALID: 400,
  PASSWORD_INCORRECT: 403,
  PASSWORD_NOT_SET: 409,
  REMOTE_NOT_CONFIGURED: 404,
  REMOTE_URL_REFUSED: 400,
  REMOTE_AUTH_FAILED: 502,
  REMOTE_UNREACHABLE: 502,
  REMOTE_BRANCH_NOT_FOUND: 404,
  REMOTE_AHEAD: 409,
  REMOTE_REJECTED: 502,
  INTERNAL_ERROR: 500,
};

/** HTTP status associated with an error code. */
export function httpStatusFor(code: ErrorCode): number {
  return statusByCode[code];
}

/** Error thrown by API handlers; serialised to {@link ApiErrorBody} by the error handler. */
export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;

  constructor(code: ErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'ApiError';
    this.code = code;
    this.statusCode = httpStatusFor(code);
  }
}
