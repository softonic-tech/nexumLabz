/**
 * Tunable security policy for the auth module.
 *
 * Injected rather than hard-coded so tests can assert the BOUNDARY (the 5th
 * failure locks, the 4th does not) in milliseconds instead of by burning real
 * time, and so an operator can tighten a window without a code change.
 */
export interface AuthPolicy {
  /** Consecutive failures before the durable lockout arms. */
  readonly maxFailedLogins: number;
  readonly lockoutMs: number;
  readonly emailVerificationTtlMs: number;
  /**
   * Short by design. A reset link sits in a mailbox, and mailboxes get
   * forwarded, backed up and shoulder-surfed; a 24-hour reset window is a
   * 24-hour account-takeover window.
   */
  readonly passwordResetTtlMs: number;
  readonly sessionTtlMs: number;
  /** How recently an admin session must have proved a second factor. */
  readonly twoFactorFreshnessMs: number;
  /**
   * Minimum interval between `session.lastSeenAt` writes. Without this every
   * authenticated request issues an UPDATE, turning the session table into the
   * hottest write target in the database for no operational gain.
   */
  readonly sessionTouchIntervalMs: number;
  readonly recoveryCodeCount: number;
}

export const AUTH_POLICY = Symbol("AUTH_POLICY");

export const DEFAULT_AUTH_POLICY: AuthPolicy = {
  maxFailedLogins: 10,
  lockoutMs: 15 * 60 * 1000,
  emailVerificationTtlMs: 24 * 60 * 60 * 1000,
  passwordResetTtlMs: 60 * 60 * 1000,
  sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
  twoFactorFreshnessMs: 15 * 60 * 1000,
  sessionTouchIntervalMs: 60 * 1000,
  recoveryCodeCount: 10,
};

/** Rate-limit budgets per endpoint, keyed by client IP. */
export interface RateLimitRule {
  readonly limit: number;
  readonly windowMs: number;
}

/**
 * `satisfies` rather than a `Record<string, RateLimitRule>` annotation: the
 * annotation would widen the keys to `string`, and under
 * `noUncheckedIndexedAccess` every lookup would then be `RateLimitRule |
 * undefined`, forcing a meaningless fallback at each of the eight call sites.
 * This way the keys stay literal and `AUTH_RATE_LIMITS.login` is total.
 */
export const AUTH_RATE_LIMITS = {
  // Tight: this is the credential-stuffing surface.
  login: { limit: 10, windowMs: 15 * 60 * 1000 },
  register: { limit: 5, windowMs: 60 * 60 * 1000 },
  // Also an email-bomb surface, not just an auth one.
  passwordResetRequest: { limit: 5, windowMs: 60 * 60 * 1000 },
  passwordResetConfirm: { limit: 10, windowMs: 60 * 60 * 1000 },
  verifyEmail: { limit: 10, windowMs: 60 * 60 * 1000 },
  resendVerification: { limit: 3, windowMs: 60 * 60 * 1000 },
  // Higher: a legitimate SPA refreshes often, and a stolen refresh token is
  // caught by reuse detection rather than by throttling.
  refresh: { limit: 60, windowMs: 15 * 60 * 1000 },
  // 6 digits is 10^6; this budget makes online brute force hopeless.
  totp: { limit: 10, windowMs: 15 * 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>;
