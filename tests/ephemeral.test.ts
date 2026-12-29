import { describe, expect, test } from "bun:test";
import { Bot } from "grammy/web";
import type { Update } from "grammy/types";
import {
  checkoffCallbackData,
  editPrivateView,
  escapeHtml,
  myGoalsCallbackData,
  registerEphemeralCommands,
  sendPrivateView,
} from "../src/bot/ephemeral";

interface ApiCall {
  method: string;
  payload: Record<string, unknown>;
}

const user = { id: 42, is_bot: false, first_name: "Asha" };
const groupChat = { id: -1007, type: "supergroup" as const, title: "Study" };
const privateChat = { id: 42, type: "private" as const, first_name: "Asha" };

function myGoalsView(dayId: number, done: boolean) {
  const title = "Study <1h> & notes";
  return {
    text: done
      ? `Done for today ✅ 1/1 · day ${dayId}`
      : `Your goals today: 0/1. You need 1.\n⬜ ${escapeHtml(title)}`,
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: done ? "✅ Study <1h> & notes" : "⬜ Study <1h> & notes",
            callback_data: checkoffCallbackData(dayId, 5, done ? 0 : 1),
          },
        ],
      ],
    },
  };
}

function createSpikeBot(calls: ApiCall[]): Bot {
  const bot = new Bot("TEST_TOKEN", {
    botInfo: {
      id: 999,
      is_bot: true,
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
    },
  });
  bot.api.config.use((_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    if (method === "sendMessage") {
      const ephemeral =
        (payload as { ephemeral_message_parameters?: unknown })
          .ephemeral_message_parameters !== undefined;
      return Promise.resolve({
        ok: true,
        result: ephemeral
          ? {
              message_id: 0,
              ephemeral_message_id: 9,
              date: 0,
              chat: groupChat,
            }
          : { message_id: 201, date: 0, chat: privateChat },
      }) as never;
    }
    return Promise.resolve({ ok: true, result: true }) as never;
  });

  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data;
    if (data.startsWith("my:")) {
      await sendPrivateView(ctx, myGoalsView(Number(data.slice(3)), false));
    } else if (data.startsWith("c:")) {
      const [, dayId, , done] = data.split(":");
      const edited = await editPrivateView(
        ctx,
        myGoalsView(Number(dayId), done === "1"),
      );
      if (!edited) await ctx.answerCallbackQuery({ text: "That day is closed." });
    }
  });

  bot.on("message:text", async (ctx) => {
    if (ctx.chat.type !== "private") return;
    if (ctx.msg.text === "/mygoals") {
      await sendPrivateView(ctx, myGoalsView(17, false));
    } else if (ctx.msg.text.startsWith("/addgoal ")) {
      const title = ctx.msg.text.slice("/addgoal ".length);
      await ctx.reply(`Added: ${escapeHtml(title)}. Starts tomorrow.`, {
        parse_mode: "HTML",
      });
    }
  });

  return bot;
}

function groupCallback(data: string, ephemeral = false): Update {
  return {
    update_id: 1,
    callback_query: {
      id: ephemeral ? "q2" : "q1",
      from: user,
      chat_instance: "inst",
      data,
      message: ephemeral
        ? {
            message_id: 0,
            ephemeral_message_id: 9,
            date: 0,
            chat: groupChat,
            text: "Your goals today",
          }
        : {
            message_id: 100,
            date: 0,
            chat: groupChat,
            text: "Daily card",
          },
    },
  } as unknown as Update;
}

function privateCommand(text: string): Update {
  return {
    update_id: 2,
    message: {
      message_id: 10,
      date: 0,
      chat: privateChat,
      from: user,
      text,
      entities: [{ offset: 0, length: text.split(" ")[0]!.length, type: "bot_command" }],
    },
  } as unknown as Update;
}

describe("grammY ephemeral private views", () => {
  test("My goals callback sends an ephemeral group view and answers the callback", async () => {
    const calls: ApiCall[] = [];
    const bot = createSpikeBot(calls);

    await bot.handleUpdate(groupCallback(myGoalsCallbackData(17)));

    expect(calls.map((c) => c.method)).toEqual([
      "sendMessage",
      "answerCallbackQuery",
    ]);
    const sent = calls[0]!.payload;
    expect(sent.ephemeral_message_parameters).toEqual({
      callback_query_id: "q1",
    });
    expect(sent.parse_mode).toBe("HTML");
    expect(sent.text).toContain("Study &lt;1h&gt; &amp; notes");
    expect(sent.text).not.toContain("Study <1h>");
    expect(sent).not.toHaveProperty("chat_id");
    expect(calls[1]!.payload.callback_query_id).toBe("q1");
  });

  test("goal tap edits the ephemeral view in place", async () => {
    const calls: ApiCall[] = [];
    const bot = createSpikeBot(calls);

    await bot.handleUpdate(groupCallback(checkoffCallbackData(17, 5, 1), true));

    expect(calls.map((c) => c.method)).toEqual([
      "editEphemeralMessageText",
      "answerCallbackQuery",
    ]);
    expect(calls[0]!.payload).toMatchObject({
      chat_id: -1007,
      receiver_user_id: 42,
      ephemeral_message_id: 9,
      parse_mode: "HTML",
    });
    expect(String(calls[0]!.payload.text)).toContain("Done for today ✅ 1/1");
  });

  test("private commands answer only in private chat with escaped goal names", async () => {
    const calls: ApiCall[] = [];
    const bot = createSpikeBot(calls);

    await bot.handleUpdate(privateCommand("/mygoals"));
    await bot.handleUpdate(privateCommand("/addgoal Study <1h> & notes"));

    expect(calls).toHaveLength(2);
    expect(calls[0]!.method).toBe("sendMessage");
    expect(calls[0]!.payload.chat_id).toBe(42);
    expect(calls[1]!.method).toBe("sendMessage");
    expect(calls[1]!.payload.chat_id).toBe(42);
    expect(String(calls[1]!.payload.text)).toBe(
      "Added: Study &lt;1h&gt; &amp; notes. Starts tomorrow.",
    );
    expect(calls[1]!.payload.parse_mode).toBe("HTML");
    for (const call of calls) {
      expect(call.payload.chat_id).toBe(42);
      expect(call.payload).not.toHaveProperty("ephemeral_message_parameters");
    }
  });

  test("ephemeral commands are registered for group chats and callback data stays under 64 bytes", async () => {
    const calls: ApiCall[] = [];
    const bot = createSpikeBot(calls);

    await registerEphemeralCommands(bot);

    expect(calls[0]!.method).toBe("setMyCommands");
    const commands = calls[0]!.payload.commands as Array<{
      command: string;
      is_ephemeral?: boolean;
    }>;
    expect(commands.find((c) => c.command === "mygoals")?.is_ephemeral).toBe(true);
    expect(commands.find((c) => c.command === "addgoal")?.is_ephemeral).toBe(true);
    expect(calls[0]!.payload.scope).toEqual({ type: "all_group_chats" });
    expect(checkoffCallbackData(999999, 999999, 1).length).toBeLessThanOrEqual(64);
    expect(myGoalsCallbackData(999999).length).toBeLessThanOrEqual(64);
  });

  test("escapeHtml covers all HTML parse mode special characters", () => {
    expect(escapeHtml(`a & <b> "c" 'd'`)).toBe(
      `a &amp; &lt;b&gt; "c" 'd'`,
    );
  });
});
