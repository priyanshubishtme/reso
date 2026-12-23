export interface InlineButton {
  text: string;
  callbackData: string;
}

export interface TelegramUpdate {
  update_id: number;
  callback_query?: {
    id: string;
    data?: string;
    from?: { id?: number };
    message?: { chat?: { id?: number }; message_id?: number };
  };
  message?: {
    chat?: { id?: number };
    from?: { id?: number };
    text?: string;
  };
}

export interface TelegramTransport {
  sendMessage(chatId: string, text: string, buttons?: InlineButton[][]): Promise<{ messageId?: string }>;
  answerCallbackQuery(callbackId: string, text?: string): Promise<void>;
}

type FetchLike = typeof fetch;

const MAX_MESSAGE_LENGTH = 3900;

function splitMessage(text: string): string[] {
  if (text.length <= MAX_MESSAGE_LENGTH) return [text];
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > MAX_MESSAGE_LENGTH) {
    let cut = remaining.lastIndexOf("\n", MAX_MESSAGE_LENGTH);
    if (cut < MAX_MESSAGE_LENGTH / 2) cut = MAX_MESSAGE_LENGTH;
    chunks.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut).trimStart();
  }
  if (remaining.length > 0) chunks.push(remaining);
  return chunks;
}

/**
 * Telegram Bot API client. The bot token is kept out of logs and error text.
 */
export class TelegramClient implements TelegramTransport {
  private readonly botToken: string;
  private readonly fetchFn: FetchLike;

  constructor(botToken: string, fetchFn: FetchLike = fetch) {
    this.botToken = botToken;
    this.fetchFn = fetchFn;
  }

  private async call(method: string, payload: Record<string, unknown>): Promise<unknown> {
    const response = await this.fetchFn(`https://api.telegram.org/bot${this.botToken}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000)
    });
    if (!response.ok) throw new Error(`Telegram ${method} failed with status ${response.status}`);
    const parsed = (await response.json()) as { ok?: boolean; result?: unknown };
    if (parsed.ok !== true) throw new Error(`Telegram ${method} returned ok=false`);
    return parsed.result;
  }

  async sendMessage(
    chatId: string,
    text: string,
    buttons?: InlineButton[][]
  ): Promise<{ messageId?: string }> {
    const chunks = splitMessage(text);
    let messageId: string | undefined;
    for (let i = 0; i < chunks.length; i += 1) {
      const isLast = i === chunks.length - 1;
      const payload: Record<string, unknown> = { chat_id: chatId, text: chunks[i] ?? "" };
      if (isLast && buttons !== undefined && buttons.length > 0) {
        payload.reply_markup = {
          inline_keyboard: buttons.map((row) => row.map((button) => ({ text: button.text, callback_data: button.callbackData })))
        };
      }
      const result = await this.call("sendMessage", payload);
      if (result !== null && typeof result === "object" && "message_id" in result) {
        const rawId = (result as { message_id?: unknown }).message_id;
        if (rawId !== undefined) messageId = String(rawId);
      }
    }
    return { messageId };
  }

  async answerCallbackQuery(callbackId: string, text?: string): Promise<void> {
    const payload: Record<string, unknown> = { callback_query_id: callbackId };
    if (text !== undefined) payload.text = text.slice(0, 200);
    await this.call("answerCallbackQuery", payload);
  }

  async getUpdates(offset: number, timeoutSeconds: number): Promise<TelegramUpdate[]> {
    const result = await this.call("getUpdates", {
      offset,
      timeout: Math.max(0, Math.min(timeoutSeconds, 30)),
      allowed_updates: ["message", "callback_query"]
    });
    return Array.isArray(result) ? (result as TelegramUpdate[]) : [];
  }
}
