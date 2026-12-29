import type { Context } from "grammy/web";

export const NOT_ADMIN_REPLY = "Only group admins can do that.";
export const RATE_LIMIT_REPLY = "Slow down a little and try again in a minute.";

export interface Actor {
  userId: number;
  chatId: number | null;
  chatType: string | null;
}

export type CallbackIntent =
  | { kind: "join" }
  | { kind: "my"; dayId: number }
  | { kind: "checkoff"; dayId: number; goalId: number; done: 0 | 1 }
  | { kind: "delete"; confirm: boolean };

function positiveInt(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function actorFromContext(ctx: Context): Actor | null {
  const callback = ctx.callbackQuery;
  const from = callback?.from ?? ctx.from;
  const chat = callback?.message?.chat ?? ctx.chat;
  if (!from || !Number.isSafeInteger(from.id) || from.id <= 0) return null;
  return {
    userId: from.id,
    chatId: chat && Number.isSafeInteger(chat.id) ? chat.id : null,
    chatType: chat?.type ?? null,
  };
}

export function requireActor(ctx: Context): Actor {
  const actor = actorFromContext(ctx);
  if (!actor) throw new Error("Missing Telegram actor");
  return actor;
}

/** Callback data never carries user or chat IDs; ownership always comes from the Telegram context. */
export function parseCallbackData(data: string | undefined): CallbackIntent | null {
  if (!data) return null;
  if (data === "join") return { kind: "join" };
  if (data === "del:y") return { kind: "delete", confirm: true };
  if (data === "del:n") return { kind: "delete", confirm: false };
  if (data.startsWith("my:")) {
    const dayId = positiveInt(data.slice(3));
    return dayId === null ? null : { kind: "my", dayId };
  }
  if (data.startsWith("c:")) {
    const parts = data.split(":");
    if (parts.length !== 4) return null;
    const dayId = positiveInt(parts[1] ?? "");
    const goalId = positiveInt(parts[2] ?? "");
    const done = parts[3];
    if (dayId === null || goalId === null || (done !== "0" && done !== "1")) {
      return null;
    }
    return { kind: "checkoff", dayId, goalId, done: done === "1" ? 1 : 0 };
  }
  return null;
}

export function ownedByContext(
  actor: Actor,
  row: { chat_id: number; user_id: number },
): boolean {
  return actor.chatId === row.chat_id && actor.userId === row.user_id;
}

export async function isGroupAdmin(
  ctx: Context,
  chatId: number,
  userId: number,
): Promise<boolean> {
  try {
    const member = await ctx.api.getChatMember(chatId, userId);
    return member.status === "creator" || member.status === "administrator";
  } catch {
    return false;
  }
}

export async function notifyNotAdmin(ctx: Context): Promise<void> {
  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery({ text: NOT_ADMIN_REPLY, show_alert: true });
  } else {
    await ctx.reply(NOT_ADMIN_REPLY);
  }
}

export async function allowAction(
  ctx: Context,
  limiter: RateLimit | undefined,
  userId: number,
): Promise<boolean> {
  if (!limiter) throw new Error("Rate limiting binding is missing");
  const { success } = await limiter.limit({ key: `user:${userId}` });
  if (!success) {
    if (ctx.callbackQuery) {
      await ctx.answerCallbackQuery({ text: RATE_LIMIT_REPLY, show_alert: true });
    } else {
      await ctx.reply(RATE_LIMIT_REPLY);
    }
    return false;
  }
  return true;
}
