import { create } from '@bufbuild/protobuf'
import { Code, ConnectError } from '@connectrpc/connect'
import { expect, it } from 'vitest'
import { ConnectTelegramRequestSchema } from '~/gen/harness/apps/v1/apps_pb'
import { ErrorInfoSchema } from '~/gen/harness/common/v1/errors_pb'
import { resolveTelegramError, validateTelegram } from '~/lib/settings/telegram'

it('identifies invalid fields and allows unchanged credentials on edit', () => {
  const settings = create(ConnectTelegramRequestSchema)
  expect(validateTelegram(settings)).toBeUndefined()
  settings.apiId = '123'
  expect(validateTelegram(settings)).toContain('API Hash')
  settings.apiHash = 'a'.repeat(32)
  expect(validateTelegram(settings)).toBeUndefined()
  settings.apiId = '2147483648'
  expect(validateTelegram(settings)).toContain('API ID')
  settings.apiId = '123'
  settings.groupIds = ['42']
  expect(validateTelegram(settings)).toContain('negative')
  settings.groupIds = ['-42']
  settings.token = 'invalid'
  expect(validateTelegram(settings)).toContain('@BotFather')
})

it('distinguishes a rejected token from setup failure and hides untrusted error text', () => {
  const details = [{ desc: ErrorInfoSchema, value: { upstreamStatus: 401 } }]
  expect(resolveTelegramError(new ConnectError('Telegram rejected getWebhookInfo', Code.Unavailable, undefined, details))).toContain('@BotFather')
  expect(resolveTelegramError(new ConnectError('Telegram rejected setMySettings', Code.Unavailable, undefined, details))).toContain('setMySettings')
  expect(resolveTelegramError(new Error('Telegram rejected secret'))).toBeUndefined()
})
