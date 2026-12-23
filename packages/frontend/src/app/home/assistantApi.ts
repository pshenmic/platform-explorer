export type Message = { role: 'user' | 'assistant'; content: string }

const storageKey = 'pe:assistant:testnet'
const lifetime = 30 * 60 * 1000

export function readConversation(): { messages: Message[]; expiresAt: number } {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
    if (
      saved?.expiresAt > Date.now() &&
      Array.isArray(saved.messages) &&
      saved.messages.every(
        (item: Message) =>
          ['user', 'assistant'].includes(item.role) && typeof item.content === 'string'
      )
    ) {
      return saved
    }
    sessionStorage.removeItem(storageKey)
  } catch {}
  return { messages: [], expiresAt: 0 }
}

export function saveConversation(messages: Message[]) {
  const conversation = { messages: messages.slice(-20), expiresAt: Date.now() + lifetime }
  try {
    if (messages.length) sessionStorage.setItem(storageKey, JSON.stringify(conversation))
    else sessionStorage.removeItem(storageKey)
  } catch {}
  return conversation
}

export async function ask(query: string, messages: Message[], signal: AbortSignal) {
  const history = messages.map(({ role, content }) => ({
    role,
    content: Array.from(content).slice(0, 4000).join('')
  }))
  const response = await fetch('/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, history }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(90000)])
  })
  if (response.status === 429) {
    const seconds = Number(response.headers.get('Retry-After'))
    throw new Error(
      seconds > 0 ? `Too many requests. Retry in ${seconds}s.` : 'Please try again in a minute.'
    )
  }
  if (!response.ok) throw new Error('Assistant unavailable. Please try again later.')
  const { answer } = await response.json()
  if (typeof answer !== 'string' || !answer.trim())
    throw new Error('No answer received. Try again.')
  return answer
}
