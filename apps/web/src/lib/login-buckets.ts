/**
 * Which sign-in rate limits apply to an attempt (pure, unit tested; used by
 * `server/login-throttle.ts`).
 *
 *  - `client`: per client address (IPv6 /64) and per address + client – always;
 *  - `address`: per e-mail address from anywhere (hard block, serialised slot) – NOT for the
 *    published login of a public demo: its address is public, so strangers (or simply many
 *    visitors) could otherwise lock every visitor out. The per-client limits still apply.
 */
export interface LoginBucketPlan {
  client: boolean;
  address: boolean;
}

export function loginBucketPlan(options: { sharedDemoAccount: boolean }): LoginBucketPlan {
  return { client: true, address: !options.sharedDemoAccount };
}
