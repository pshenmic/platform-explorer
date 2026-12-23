import { useCallback, useEffect, useRef, useState } from 'react'
import { ask, readConversation, saveConversation } from './assistantApi'

export function useAssistant() {
  const request = useRef<AbortController | null>(null)
  const [conversation, setConversation] = useState(readConversation)
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')

  const clear = useCallback(() => {
    setConversation(saveConversation([]))
    setError('')
  }, [])

  async function submit(value: string, restore: (query: string) => void) {
    const query = value.trim()
    if (!query || request.current) return
    const controller = new AbortController()
    request.current = controller
    setPending(query)
    setError('')
    const history = conversation.expiresAt > Date.now() ? conversation.messages : []
    try {
      const answer = await ask(query, history, controller.signal)
      if (!controller.signal.aborted) {
        setConversation(
          saveConversation([
            ...history,
            { role: 'user', content: query },
            { role: 'assistant', content: answer }
          ])
        )
      }
    } catch (reason) {
      restore(query)
      if (!controller.signal.aborted) {
        setError(
          reason instanceof Error && reason.name === 'Error'
            ? reason.message
            : 'Could not get an answer. Please retry.'
        )
      }
    } finally {
      request.current = null
      setPending('')
    }
  }

  useEffect(() => () => request.current?.abort(), [])

  useEffect(() => {
    if (pending || !conversation.messages.length) return
    const timer = setTimeout(clear, Math.max(0, conversation.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [conversation, pending, clear])

  return {
    messages: conversation.messages,
    pending,
    error,
    submit,
    clear,
    stop: () => request.current?.abort()
  }
}
