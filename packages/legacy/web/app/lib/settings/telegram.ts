import { ConnectError } from '@connectrpc/connect'
import { tt } from '~~/modules/locales/runtime'
import type { ConnectTelegramRequest } from '~/gen/harness/apps/v1/apps_pb'
import { ErrorInfoSchema } from '~/gen/harness/common/v1/errors_pb'
import { errorText } from '~/lib/error'

/** Check the same credential formats as the server without echoing secrets.
 * @param settings Trimmed request with omitted secrets on edit.
 * @returns A field-specific correction when the request is invalid.
 */
export function validateTelegram(settings: ConnectTelegramRequest): string | undefined {
  if (settings.token && !/^[1-9]\d*:[\w-]{20,}$/.test(settings.token)) return tt('Paste the full bot token from @BotFather, including the number before the colon.')
  if (!settings.cloud && (settings.apiId || settings.apiHash)) {
    if (!/^[1-9]\d{0,9}$/.test(settings.apiId) || Number(settings.apiId) > 2147483647) return tt('API ID must be a number between 1 and 2147483647.')
    if (!/^[a-f0-9]{32}$/i.test(settings.apiHash)) return tt('API Hash must contain 32 characters (0–9, a–f). Copy it from my.telegram.org.')
  }
  if (settings.groupIds.some(id => !/^-\d+$/.test(id))) return tt('Telegram group IDs must be negative numbers. Separate them with commas.')
}

/** Translate known server errors without exposing arbitrary upstream responses.
 * @param cause Failed settings operation.
 * @returns A safe message or undefined for the operation-specific fallback.
 */
export function resolveTelegramError(cause: unknown): string | undefined {
  const message = errorText(cause)
  switch (message) {
    case 'Invalid bot token':
    case 'Missing bot token': return tt('Paste the full bot token from @BotFather, including the number before the colon.')
    case 'Invalid Telegram group': return tt('Telegram group IDs must be negative numbers. Separate them with commas.')
    case 'Already connected': return tt('This bot is already connected. Open it in Chat apps to edit its settings.')
    case 'Token belongs to another bot':
    case 'Bot identity mismatch': return tt('The token belongs to a different bot.')
    case 'Missing local credentials':
    case 'Invalid Telegram application credentials': return tt('Check the API ID and API Hash for this instance.')
    case 'Local Bot API is unavailable':
    case 'Local Bot API offline':
    case 'Local Bot API failed to start': return tt('The local Bot API server could not start. Check the server configuration.')
    case 'Invalid audience':
    case 'Invalid directory group': return tt('The selected user or group is unavailable. Refresh Chat apps and try again.')
    case 'Telegram unavailable': return tt('The server could not reach the Telegram Bot API. Try again.')
  }
  const method = /^Telegram rejected (getWebhookInfo|logOut|getMe|setMySettings|setMyCommands|setChatMenuButton|deleteWebhook)$/.exec(message)?.[1]
  if (!method || !(cause instanceof ConnectError)) return
  const info = cause.findDetails(ErrorInfoSchema)[0]
  if (!info?.upstreamStatus) return
  if (info.retryAfterMs > 0n) return tt('Telegram is limiting requests. Try again in {0} seconds.', [Math.ceil(Number(info.retryAfterMs) / 1000)])
  if (info.upstreamStatus === 401 && method === 'getWebhookInfo') return tt('Telegram rejected the bot token. Copy the current token from @BotFather.')
  return tt('Telegram rejected {0} (HTTP {1}).', [method, info.upstreamStatus])
}
