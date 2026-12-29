import { Bot } from "grammy/web";

export function botInfoFromToken(token: string): {
  id: number;
  is_bot: true;
  first_name: string;
  username: string;
  can_join_groups: boolean;
  can_read_all_group_messages: boolean;
  supports_guest_queries: boolean;
  supports_inline_queries: boolean;
  needs_inline_query_location: boolean;
  can_connect_to_business: boolean;
  has_main_web_app: boolean;
  has_topics_enabled: boolean;
  allows_users_to_create_topics: boolean;
  has_topic_sidebar: boolean;
  can_manage_bots: boolean;
  supports_join_request_queries: boolean;
} {
  const rawId = token.split(":")[0] ?? "";
  const id = Number(rawId);
  if (!/^\d+$/.test(rawId) || !Number.isSafeInteger(id) || id <= 0) {
    throw new Error("Invalid bot token format");
  }
  return {
    id,
    is_bot: true,
    first_name: "Striklyn",
    username: "striklyn_bot",
    can_join_groups: true,
    can_read_all_group_messages: false,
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
}

export function createBot(env: { BOT_TOKEN: string }): Bot {
  return new Bot(env.BOT_TOKEN, { botInfo: botInfoFromToken(env.BOT_TOKEN) });
}
