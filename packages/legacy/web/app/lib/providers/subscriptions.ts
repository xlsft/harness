/** Local subscription IDs mapped to the provider artwork used by the catalog. */
export const PLAN_LOGOS: Record<string, string> = {
  'chatgpt': 'openai',
  'kimi-code': 'kimi',
  'kimi-code-global': 'kimi',
  'zai-coding': 'zai',
  'huggingface': 'huggingface',
  'minimax-plan': 'minimax',
  'ollama-cloud': 'ollama'
}

/** Account dashboards for managing usage outside Harness. */
export const PLAN_USAGE: Record<string, string> = {
  'chatgpt': 'https://chatgpt.com/settings/usage',
  'kimi-code': 'https://www.kimi.com/code/console',
  'kimi-code-global': 'https://www.kimi.ai/code/console',
  'zai-coding': 'https://z.ai/manage-apikey/coding-plan/personal/usage',
  'huggingface': 'https://huggingface.co/settings/billing',
  'minimax-plan': 'https://platform.minimax.io/user-center/payment/token-plan',
  'ollama-cloud': 'https://ollama.com/settings'
}
