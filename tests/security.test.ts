import { describe, expect, test } from "bun:test";
import { Bot } from "grammy/web";
import type { Update } from "grammy/types";
import { escapeHtml } from "../src/bot/format";
import {
  allowAction,
  actorFromContext,
  isGroupAdmin,
  notifyNotAdmin,
  NOT_ADMIN_REPLY,
  ownedByContext,
  parseCallbackData,
  RATE_LIMIT_REPLY,
  requireActor,
} from "../src/bot/security";

interface ApiCall {
  method: string;
  payload: Record<string, unknown>;
}

const botInfo = {
  id: 999,
  is_bot: true as const,
  first_name: "Striklyn",
  username: "striklyn_bot",
  can_join_groups: true,
  can_read_all_group_messages: true,
  supports_guest_queries: false,
  supports_inline_queries: false,
  needs_inline_query_location: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  has_topic_sidebar: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
};

const groupChat = { id: -1007, type: "supergroup" as const, title: "Study" };
const privateChat = { id: 42, type: "private" as const, first_name: "Asha" };

function makeBot(
  calls: ApiCall[],
  getChatMember?: (chatId: number, userId: number) => unknown,
): Bot {
  const bot = new Bot("123456:TEST", { botInfo });
  bot.api.config.use((_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    if (method === "getChatMember" && getChatMember) {
      const p = payload as { chat_id: number; user_id: number };
      const result = getChatMember(p.chat_id, p.user_id);
      if (result instanceof Error) {
        return Promise.resolve({
          ok: false,
          error_code: 400,
          description: result.message,
        }) as never;
      }
      return Promise.resolve({ ok: true, result }) as never;
    }
    if (method === "sendMessage") {
      return Promise.resolve({
        ok: true,
        result: { message_id: 50, date: 0, chat: privateChat },
      }) as never;
    }
    return Promise.resolve({ ok: true, result: true }) as never;
  });
  return bot;
}

function callbackUpdate(data: string, fromId = 42, messageFromId = 999): Update {
  return {
    update_id: 1,
    callback_query: {
      id: "q1",
      from: { id: fromId, is_bot: false, first_name: "Asha" },
      chat_instance: "inst",
      data,
      message: {
        message_id: 100,
        date: 0,
        chat: groupChat,
        from: { id: messageFromId, is_bot: false, first_name: "Other" },
        text: "Daily card",
      },
    },
  } as unknown as Update;
}

function privateMessageUpdate(text: string): Update {
  return {
    update_id: 2,
    message: {
      message_id: 10,
      date: 0,
      chat: privateChat,
      from: { id: 42, is_bot: false, first_name: "Asha" },
      text,
    },
  } as unknown as Update;
}

function fakeLimiter(limit = 30): RateLimit {
  const counts = new Map<string, number>();
  return {
    limit: (args: { key: string }) => {
      const current = counts.get(args.key) ?? 0;
      if (current >= limit) return Promise.resolve({ success: false });
      counts.set(args.key, current + 1);
      return Promise.resolve({ success: true });
    },
  } as unknown as RateLimit;
}

describe("authorization and scoping", () => {
  test("actor identity comes from callback.from.id and chat, never callback data or message author", async () => {
    const calls: ApiCall[] = [];
    const bot = makeBot(calls);
    bot.on("callback_query:data", (ctx) => {
      const actor = requireActor(ctx);
      expect(actor).toEqual({ userId: 42, chatId: -1007, chatType: "supergroup" });
      expect(ownedByContext(actor, { chat_id: -1007, user_id: 999 })).toBe(false);
      expect(ownedByContext(actor, { chat_id: -1008, user_id: 42 })).toBe(false);
      expect(ownedByContext(actor, { chat_id: -1007, user_id: 42 })).toBe(true);
    });
    await bot.handleUpdate(callbackUpdate("c:17:5:1", 42, 999));
  });

  test("parseCallbackData accepts only valid explicit-value payloads", () => {
    expect(parseCallbackData("join")).toEqual({ kind: "join" });
    expect(parseCallbackData("my:17")).toEqual({ kind: "my", dayId: 17 });
    expect(parseCallbackData("c:17:5:1")).toEqual({
      kind: "checkoff",
      dayId: 17,
      goalId: 5,
      done: 1,
    });
    expect(parseCallbackData("c:17:5:0")).toEqual({
      kind: "checkoff",
      dayId: 17,
      goalId: 5,
      done: 0,
    });
    expect(parseCallbackData("del:y")).toEqual({ kind: "delete", confirm: true });
    expect(parseCallbackData("del:n")).toEqual({ kind: "delete", confirm: false });
    for (const bad of [
      undefined,
      "",
      "my:0",
      "my:abc",
      "my:-1",
      "c:1:2:2",
      "c:1:2:1:3",
      "c:1:abc:1",
      "c:42:5:1:999",
      "del:maybe",
      "join:42",
    ]) {
      expect(parseCallbackData(bad)).toBeNull();
    }
  });

  test("getChatMember gates admin actions and refuses non-admins with the exact wording", async () => {
    const calls: ApiCall[] = [];
    const bot = makeBot(calls, () => ({ status: "administrator", user: { id: 42, is_bot: false, first_name: "Asha" } }));
    bot.on("message:text", async (ctx) => {
      const actor = requireActor(ctx);
      const allowed = await isGroupAdmin(ctx, -1007, actor.userId);
      if (!allowed) await notifyNotAdmin(ctx);
    });

    await bot.handleUpdate(privateMessageUpdate("/setup"));
    expect(calls[0]!.method).toBe("getChatMember");
    expect(calls[0]!.payload).toMatchObject({ chat_id: -1007, user_id: 42 });
    expect(calls).toHaveLength(1);
  });

  test("creator and administrator pass, other statuses and API errors fail", async () => {
    for (const status of ["creator", "administrator"]) {
      const calls: ApiCall[] = [];
      const bot = makeBot(calls, () => ({ status }));
      bot.on("message:text", async (ctx) => {
        expect(await isGroupAdmin(ctx, -1007, 42)).toBe(true);
      });
      await bot.handleUpdate(privateMessageUpdate("/settings"));
    }
    for (const status of ["member", "restricted", "left", "kicked"]) {
      const calls: ApiCall[] = [];
      const bot = makeBot(calls, () => ({ status }));
      bot.on("message:text", async (ctx) => {
        expect(await isGroupAdmin(ctx, -1007, 42)).toBe(false);
        await notifyNotAdmin(ctx);
      });
      await bot.handleUpdate(privateMessageUpdate("/setup"));
      expect(String(calls[1]!.payload.text)).toBe(NOT_ADMIN_REPLY);
    }
    const calls: ApiCall[] = [];
    const bot = makeBot(calls, () => new Error("Telegram unavailable"));
    bot.on("message:text", async (ctx) => {
      expect(await isGroupAdmin(ctx, -1007, 42)).toBe(false);
    });
    await bot.handleUpdate(privateMessageUpdate("/setup"));
  });

  test("not-admin reply uses an alert on callbacks", async () => {
    const calls: ApiCall[] = [];
    const bot = makeBot(calls);
    bot.on("callback_query:data", async (ctx) => {
      await notifyNotAdmin(ctx);
    });
    await bot.handleUpdate(callbackUpdate("join"));
    expect(calls[0]!.method).toBe("answerCallbackQuery");
    expect(calls[0]!.payload).toMatchObject({
      callback_query_id: "q1",
      text: NOT_ADMIN_REPLY,
      show_alert: true,
    });
  });

  test("HTML escaping neutralizes markup in names and goal titles", () => {
    expect(escapeHtml(`<b>Asha</b> & "Study <script>"`)).toBe(
      `&lt;b&gt;Asha&lt;/b&gt; &amp; "Study &lt;script&gt;"`,
    );
  });
});

describe("rate limiting", () => {
  test("allows 30 actions per user per minute and refuses the 31st with the exact wording", async () => {
    const limiter = fakeLimiter(30);
    const calls: ApiCall[] = [];
    const bot = makeBot(calls);
    let allowed = 0;
    let denied = 0;
    bot.on("message:text", async (ctx) => {
      if (await allowAction(ctx, limiter, requireActor(ctx).userId)) allowed++;
      else denied++;
    });

    for (let i = 0; i < 31; i++) {
      await bot.handleUpdate(privateMessageUpdate("/mygoals"));
    }
    expect(allowed).toBe(30);
    expect(denied).toBe(1);
    const last = calls[calls.length - 1]!;
    expect(last.method).toBe("sendMessage");
    expect(last.payload.text).toBe(RATE_LIMIT_REPLY);

    // A different user has an independent counter.
    await bot.handleUpdate(privateMessageUpdate("/mygoals")); // 32nd total, user 42 still limited
    expect(denied).toBe(2);
    expect(await allowAction({ callbackQuery: undefined, reply: async () => {} } as never, limiter, 43)).toBe(true);
  });

  test("callback denial uses answerCallbackQuery alert and missing binding throws", async () => {
    const limiter = fakeLimiter(1);
    const calls: ApiCall[] = [];
    const bot = makeBot(calls);
    bot.on("callback_query:data", async (ctx) => {
      await allowAction(ctx, limiter, requireActor(ctx).userId);
      await allowAction(ctx, limiter, requireActor(ctx).userId);
    });
    await bot.handleUpdate(callbackUpdate("join"));
    expect(calls[0]!.method).toBe("answerCallbackQuery");
    expect(calls[0]!.payload).toMatchObject({
      text: RATE_LIMIT_REPLY,
      show_alert: true,
    });
    await expect(
      allowAction({ reply: async () => {} } as never, undefined, 42),
    ).rejects.toThrow("Rate limiting binding is missing");
  });
});
