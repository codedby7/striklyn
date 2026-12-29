import { describe, expect, test } from "bun:test";
import type { Bot } from "grammy/web";
import type { Update } from "grammy/types";
import { botInfoFromToken } from "../src/bot/create-bot";
import { ALLOWED_UPDATES } from "../src/bot/webhook-config";
import { createWorker } from "../src/index";

const env = {
  DB: {} as D1Database,
  WEBHOOK_SECRET: "test-secret",
  BOT_TOKEN: "123456:TEST_TOKEN",
} as Env;

function postWebhook(
  app: ReturnType<typeof createWorker>,
  body: unknown,
  secret?: string,
  rawBody?: string,
): Response | Promise<Response> {
  return app.fetch(
    new Request("https://example.test/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(secret !== undefined
          ? { "x-telegram-bot-api-secret-token": secret }
          : {}),
      },
      body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
    }),
    env,
    {} as ExecutionContext,
  );
}

const update: Update = {
  update_id: 100,
  message: {
    message_id: 1,
    date: 1,
    chat: { id: 42, type: "private", first_name: "Asha" },
    from: { id: 42, is_bot: false, first_name: "Asha" },
    text: "/help",
  },
} as unknown as Update;

describe("Hono webhook entry", () => {
  test("GET /health returns liveness with no data", async () => {
    const response = await createWorker().fetch(
      new Request("https://example.test/health"),
      env,
      {} as ExecutionContext,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });

  test("rejects missing or wrong secret before parsing the body", async () => {
    let botsCreated = 0;
    const app = createWorker({
      createBot: () => {
        botsCreated++;
        return {} as Bot;
      },
    });

    const missing = await postWebhook(app, update);
    expect(missing.status).toBe(401);
    const wrong = await postWebhook(app, update, "wrong-secret");
    expect(wrong.status).toBe(401);
    const notEvenJson = await postWebhook(app, undefined, "wrong-secret", "{bad json");
    expect(notEvenJson.status).toBe(401);
    expect(botsCreated).toBe(0);

    const emptySecret = await createWorker().fetch(
      new Request("https://example.test/webhook", {
        method: "POST",
        headers: { "x-telegram-bot-api-secret-token": "" },
        body: JSON.stringify(update),
      }),
      { ...env, WEBHOOK_SECRET: "" } as Env,
      {} as ExecutionContext,
    );
    expect(emptySecret.status).toBe(401);
  });

  test("dispatches a valid update with a fresh bot per request", async () => {
    const seen: Array<{ env: Env; update: Update }> = [];
    const bots: Bot[] = [];
    const app = createWorker({
      createBot: (currentEnv) => {
        const bot = { handleUpdate: async (u: Update) => { seen.push({ env: currentEnv, update: u }); } } as unknown as Bot;
        bots.push(bot);
        return bot;
      },
    });

    const first = await postWebhook(app, update, "test-secret");
    const second = await postWebhook(app, { ...update, update_id: 101 }, "test-secret");

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(seen.map((s) => s.update.update_id)).toEqual([100, 101]);
    expect(seen.every((s) => s.env === env)).toBe(true);
    expect(bots).toHaveLength(2);
    expect(bots[0]).not.toBe(bots[1]);
  });

  test("rejects malformed JSON and updates without a positive integer update_id", async () => {
    const app = createWorker();
    expect((await postWebhook(app, undefined, "test-secret", "{bad")).status).toBe(400);
    expect((await postWebhook(app, {}, "test-secret")).status).toBe(400);
    expect((await postWebhook(app, { update_id: 0 }, "test-secret")).status).toBe(400);
    expect((await postWebhook(app, { update_id: -1 }, "test-secret")).status).toBe(400);
    expect((await postWebhook(app, { update_id: 1.5 }, "test-secret")).status).toBe(400);
  });

  test("duplicate update deliveries are accepted and safe with an idempotent handler", async () => {
    const applied = new Set<number>();
    let botCalls = 0;
    const app = createWorker({
      createBot: () =>
        ({
          handleUpdate: async (u: Update) => {
            botCalls++;
            applied.add(u.update_id); // explicit unique-key write, never a toggle
          },
        }) as unknown as Bot,
    });

    const first = await postWebhook(app, update, "test-secret");
    const duplicate = await postWebhook(app, update, "test-secret");

    expect(first.status).toBe(200);
    expect(duplicate.status).toBe(200);
    expect(botCalls).toBe(2);
    expect(applied.size).toBe(1);
  });

  test("default bot factory builds a grammY bot without a getMe subrequest", async () => {
    const response = await postWebhook(createWorker(), update, "test-secret");
    expect(response.status).toBe(200);
    expect(botInfoFromToken("123456:TEST_TOKEN").id).toBe(123456);
    expect(() => botInfoFromToken("not-a-token")).toThrow("Invalid bot token format");
  });

  test("allowed_updates includes chat_member and the other required update kinds", () => {
    expect(ALLOWED_UPDATES).toEqual([
      "message",
      "callback_query",
      "my_chat_member",
      "chat_member",
    ]);
  });
});
