/** Reactions available to both chat clients with stable names for agent feedback. */
export const CHAT_REACTIONS = {
  '👍': 'thumbs up', '👎': 'thumbs down', '❤': 'red heart', '🔥': 'fire', '👏': 'clapping hands',
  '🤔': 'thinking face', '😁': 'grinning face', '😢': 'crying face', '🎉': 'party popper', '🤯': 'exploding head'
}

/** Format a reaction on an answer as feedback to the agent.
 * @param emoji Unicode reaction supplied by the client.
 * @returns Feedback including both a glyph and its name.
 */
export function describeReaction(emoji: string) {
  const key = emoji.replace(/\uFE0F/g, '')
  if (!Object.hasOwn(CHAT_REACTIONS, key)) return
  return 'User reacted with ' + key + ' (' + CHAT_REACTIONS[key as keyof typeof CHAT_REACTIONS] + ').'
}
