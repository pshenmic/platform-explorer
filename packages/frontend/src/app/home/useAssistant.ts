import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ask,
  lifetime,
  readConversations,
  persistConversation,
  type Conversation
} from './assistantApi'

type Chat = Conversation & {
  pending?: string
  startedAt?: number
  error?: { message: string; query: string }
  unsaved?: boolean
}

export function useAssistant(network: string, onAnswer: () => void) {
  const key = `pe:assistant:${network}`
  const [chats, setChats] = useState<Chat[]>(() => readConversations(key))
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [activeId, setActiveId] = useState<string | undefined>(chats[0]?.id)
  const [tabIds, setTabIds] = useState(() => chats.slice(0, 3).map(chat => chat.id))
  const tabs = tabIds.flatMap(id => chats.find(chat => chat.id === id) ?? [])
  const requests = useRef(new Map<string, AbortController>())
  const active = chats.find(chat => chat.id === activeId)
  const draftId = active?.id ?? 'new'

  function select(id?: string) {
    if (id && !tabs.some(tab => tab.id === id)) {
      setTabIds([...tabs.slice(-2).map(tab => tab.id), id])
    }
    setActiveId(id)
  }

  function closeTab(id: string) {
    const index = tabs.findIndex(tab => tab.id === id)
    setTabIds(current => current.filter(tabId => tabId !== id))
    if (activeId === id) setActiveId((tabs[index + 1] ?? tabs[index - 1])?.id)
  }

  const setDraft = useCallback((id: string, value: string) => {
    setDrafts(current => {
      const next = { ...current }
      if (value) next[id] = value
      else delete next[id]
      return next
    })
  }, [])

  const discard = useCallback(
    (id: string) => {
      requests.current.get(id)?.abort()
      requests.current.delete(id)
      setDraft(id, '')
      setChats(current => current.filter(chat => chat.id !== id))
    },
    [setDraft]
  )

  useEffect(() => {
    const controllers = requests.current
    return () => {
      for (const controller of controllers.values()) controller.abort()
      controllers.clear()
    }
  }, [])

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== key && event.key !== null) return
      const saved = readConversations(key)
      setChats(current => {
        const local = current.filter(
          chat =>
            chat.unsaved ||
            !chat.messages.length ||
            ((chat.pending || chat.error) &&
              saved.some(item => item.id === chat.id && item.updatedAt === chat.updatedAt))
        )
        const ids = new Set(local.map(chat => chat.id))
        return [...local, ...saved.filter(chat => !ids.has(chat.id))]
      })
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key])

  const remove = useCallback(
    (id: string) => {
      discard(id)
      void persistConversation(key, id)
    },
    [discard, key]
  )

  useEffect(() => {
    if (!chats.length) return
    const next = Math.min(...chats.map(chat => chat.updatedAt)) + lifetime
    const timer = setTimeout(
      () => {
        for (const chat of chats) {
          if (chat.updatedAt + lifetime <= Date.now()) remove(chat.id)
        }
      },
      Math.max(0, next - Date.now())
    )
    return () => clearTimeout(timer)
  }, [chats, remove])

  function update(id: string, changes: Partial<Chat>) {
    setChats(current => current.map(item => (item.id === id ? { ...item, ...changes } : item)))
  }

  async function submit(value: string) {
    const query = value.trim()
    const id = active?.id ?? crypto.randomUUID()
    if (!query || requests.current.has(id)) return
    const controller = new AbortController()
    requests.current.set(id, controller)
    const chat: Chat = {
      id,
      pending: query,
      updatedAt: active?.updatedAt ?? Date.now(),
      startedAt: Date.now(),
      messages: active?.messages ?? [],
      title: active?.title ?? query.slice(0, 80)
    }
    setDraft(draftId, '')
    setChats(current => [chat, ...current.filter(item => item.id !== id)])
    select(id)
    try {
      const answer = await ask(query, chat.messages, controller.signal)
      if (controller.signal.aborted) return
      const messages: Conversation['messages'] = [
        ...chat.messages,
        { role: 'user', content: query },
        { role: 'assistant', content: answer }
      ]
      const completed = {
        id,
        title: chat.title,
        messages: messages.slice(-20),
        updatedAt: Date.now()
      }
      const saved = await persistConversation(
        key,
        completed,
        active?.messages.length && !active.unsaved ? active.updatedAt : undefined
      )
      if (controller.signal.aborted) return
      if (saved === false) {
        const latest = readConversations(key).find(item => item.id === id)
        if (latest) {
          update(id, { ...latest, pending: '', startedAt: undefined })
          setDraft(id, query)
        } else discard(id)
        return
      }
      update(id, { ...completed, pending: '', startedAt: undefined, unsaved: saved === null })
      onAnswer()
    } catch (reason) {
      const error = controller.signal.aborted
        ? ''
        : reason instanceof Error && reason.name === 'Error'
          ? reason.message
          : 'Could not get an answer. Please retry.'
      if (!requests.current.has(id)) return
      setDraft(id, query)
      update(id, {
        pending: '',
        startedAt: undefined,
        error: error ? { message: error, query } : undefined
      })
    } finally {
      requests.current.delete(id)
    }
  }

  return {
    chats,
    active,
    messages: active?.messages ?? [],
    pending: active?.pending,
    error: active?.error,
    draft: drafts[draftId] ?? '',
    onDraftChange: (draft: string) => setDraft(draftId, draft),
    tabs,
    closeTab,
    select,
    remove,
    submit,
    stop: () => {
      if (!active?.pending) return
      if (active.messages.length) {
        requests.current.get(active.id)?.abort()
      } else {
        discard(active.id)
        setActiveId(undefined)
        setDraft('new', active.pending)
      }
    }
  }
}
