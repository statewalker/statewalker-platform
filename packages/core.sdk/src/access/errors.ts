/** A token that is missing, forged or expired (401), a request the authorizer refuses (403), or a
 * resource the caller may not see (404: a hidden path answers as a missing one). */
export class AuthError extends Error {
  readonly status: 401 | 403 | 404;
  /** The token's user, when the token held but the request was refused. */
  readonly user?: string;
  constructor(status: 401 | 403 | 404, message: string, user?: string) {
    super(message);
    this.status = status;
    this.user = user;
  }
}
