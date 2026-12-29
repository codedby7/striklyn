import { Hono } from "hono";
import type { Bot } from "grammy/web";
import type { Update } from "grammy/types";
import { createBot } from "./bot/create-bot";

export interface WorkerOptions {
  createBot?: (env: Env) => Bot;
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const left = enc.encode(a);
  const right = enc.encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

function isUpdate(value: unknown): value is Update {
  if (typeof value !== "object" || value === null) return false;
  const id = (value as { update_id?: unknown }).update_id;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0;
}

export function createWorker(options: WorkerOptions = {}) {
  const app = new Hono<{ Bindings: Env }>();

  app.get("/health", (c) => c.text("ok"));

  app.post("/webhook", async (c) => {
    const provided = c.req.header("x-telegram-bot-api-secret-token");
    const expected = c.env.WEBHOOK_SECRET;
    if (!provided || !expected || !constantTimeEqual(provided, expected)) {
      return c.text("Unauthorized", 401);
    }

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.text("Bad request", 400);
    }
    if (!isUpdate(body)) {
      return c.text("Bad request", 400);
    }

    const bot = (options.createBot ?? createBot)(c.env);
    await bot.handleUpdate(body);
    return c.text("ok");
  });

  return {
    fetch(
      request: Request,
      env: Env,
      ctx: ExecutionContext,
    ): Response | Promise<Response> {
      return app.fetch(request, env, ctx);
    },
    scheduled(
      _controller: ScheduledController,
      _env: Env,
      _ctx: ExecutionContext,
    ): Promise<void> {
      return Promise.resolve();
    },
  };
}

export default createWorker();
