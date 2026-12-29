// Usage: STRIKLYN_WEBHOOK_URL=https://... BOT_TOKEN=... WEBHOOK_SECRET=... \
//   bun scripts/set-webhook.ts --confirm
// Owner approval is required before registering a production webhook.
import { ALLOWED_UPDATES } from "../src/bot/webhook-config";

const url = process.env.STRIKLYN_WEBHOOK_URL;
const token = process.env.BOT_TOKEN;
const secret = process.env.WEBHOOK_SECRET;

if (!process.argv.includes("--confirm")) {
  console.error("Pass --confirm to register the webhook.");
  process.exit(1);
}
if (!url || !token || !secret) {
  console.error("Set STRIKLYN_WEBHOOK_URL, BOT_TOKEN and WEBHOOK_SECRET in the environment.");
  process.exit(1);
}
if (!url.startsWith("https://")) {
  console.error("Webhook URL must use https.");
  process.exit(1);
}

const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    url,
    secret_token: secret,
    allowed_updates: ALLOWED_UPDATES,
    drop_pending_updates: false,
  }),
});

if (!response.ok) {
  console.error(`Telegram rejected setWebhook (HTTP ${response.status}).`);
  process.exit(1);
}
const result = (await response.json()) as { ok: boolean; description?: string };
if (!result.ok) {
  console.error(`Telegram rejected setWebhook: ${result.description ?? "unknown error"}`);
  process.exit(1);
}
console.log(`Webhook registered for ${url} with allowed_updates: ${ALLOWED_UPDATES.join(", ")}`);
