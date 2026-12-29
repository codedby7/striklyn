// Wrangler secrets (set with `wrangler secret put`, never stored in config or code).
interface Env {
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  ACTIONS_LIMITER: RateLimit;
}
