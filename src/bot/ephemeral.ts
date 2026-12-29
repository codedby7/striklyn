import type { Bot, Context } from "grammy/web";
import type { InlineKeyboardMarkup } from "grammy/types";

export interface PrivateView {
  text: string;
  reply_markup?: InlineKeyboardMarkup;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function myGoalsCallbackData(dayId: number): string {
  return `my:${dayId}`;
}

export function checkoffCallbackData(
  dayId: number,
  goalId: number,
  done: 0 | 1,
): string {
  return `c:${dayId}:${goalId}:${done}`;
}

export async function sendPrivateView(
  ctx: Context,
  view: PrivateView,
): Promise<{ ephemeralMessageId?: number; messageId?: number }> {
  const callback = ctx.callbackQuery;
  if (callback) {
    const sent = await ctx.api.sendMessageEphemeralForCallback(
      callback.id,
      view.text,
      { parse_mode: "HTML", reply_markup: view.reply_markup },
    );
    await ctx.answerCallbackQuery();
    return {
      ephemeralMessageId: sent.ephemeral_message_id,
      messageId: sent.message_id,
    };
  }
  if (ctx.chat?.type !== "private") {
    throw new Error("A private view needs a callback query or a private chat");
  }
  const sent = await ctx.api.sendMessage(ctx.chat.id, view.text, {
    parse_mode: "HTML",
    reply_markup: view.reply_markup,
  });
  return { messageId: sent.message_id };
}

export async function editPrivateView(
  ctx: Context,
  view: PrivateView,
): Promise<boolean> {
  const callback = ctx.callbackQuery;
  const message = callback?.message;
  if (!callback || !message) return false;

  if (typeof message.ephemeral_message_id === "number") {
    await ctx.api.editEphemeralMessageText(
      message.chat.id,
      callback.from.id,
      message.ephemeral_message_id,
      view.text,
      { parse_mode: "HTML", reply_markup: view.reply_markup },
    );
  } else {
    await ctx.api.editMessageText(
      message.chat.id,
      message.message_id,
      view.text,
      { parse_mode: "HTML", reply_markup: view.reply_markup },
    );
  }
  await ctx.answerCallbackQuery();
  return true;
}

export function registerEphemeralCommands(bot: Bot): Promise<true> {
  return bot.api.setMyCommands(
    [
      { command: "mygoals", description: "Today's goals", is_ephemeral: true },
      { command: "addgoal", description: "Add a personal goal", is_ephemeral: true },
      { command: "editgoal", description: "Edit a personal goal", is_ephemeral: true },
      { command: "removegoal", description: "Remove a personal goal", is_ephemeral: true },
      { command: "deleteme", description: "Delete my data", is_ephemeral: true },
    ],
    { scope: { type: "all_group_chats" } },
  );
}
