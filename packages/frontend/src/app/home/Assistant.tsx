import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDrag } from '@use-gesture/react'
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  GripVertical,
  Maximize2,
  Minimize2,
  Plus,
  Sparkles,
  Square,
  Trash2,
  X
} from 'lucide-react'
import { validateInput } from './heroQuery'
import TimeDelta from '../../components/data/TimeDelta'
import type { useAssistant } from './useAssistant'
import './Assistant.css'

const loadAnswer = () => import('./AssistantAnswer')
const AssistantAnswer = lazy(loadAnswer)

const examples = [
  'What is the current epoch?',
  'Show rewards for the last week',
  'Compare daily transactions'
]

const prompts = [
  ...examples,
  'Compare validator rewards',
  'Show current epoch statistics',
  'Show daily transaction volume',
  'Show documents created this week',
  'Show token activity'
]

function AssistantExamples({
  onAsk,
  suggestions
}: {
  onAsk: (question: string) => void
  suggestions?: string[]
}) {
  if (suggestions?.length === 0) return null
  return (
    <div className="Assistant__Examples">
      <strong>{suggestions ? 'Suggestions' : 'Try asking'}</strong>
      {(suggestions ?? examples).map(example => (
        <button key={example} type="button" onClick={() => onAsk(example)}>
          {example}
          <ArrowUpRight size={15} aria-hidden />
        </button>
      ))}
    </div>
  )
}

type AssistantState = ReturnType<typeof useAssistant>

function MatchedTitle({ title, term }: { title: string; term: string }) {
  const index = title.toLowerCase().indexOf(term)
  if (!term || index < 0) return title
  return (
    <>
      {title.slice(0, index)}
      <mark>{title.slice(index, index + term.length)}</mark>
      {title.slice(index + term.length)}
    </>
  )
}

function RecentChats({
  chats,
  term = '',
  active,
  onSelect,
  remove
}: Pick<AssistantState, 'chats'> & {
  term?: string
  active?: AssistantState['active']
  onSelect: (id: string) => void
  remove?: (id: string) => void
}) {
  const [confirmId, setConfirmId] = useState<string>()
  if (!chats.length) return null
  return (
    <div className="Assistant__Recent">
      <strong>
        {term ? 'Matching chats' : 'Recent chats'} <small>{chats.length}</small>
      </strong>
      <div className="Assistant__ChatList" key={term}>
        {chats.map(chat => (
          <div className="Assistant__ChatRow" key={chat.id}>
            <button type="button" onClick={() => onSelect(chat.id)} aria-current={active === chat}>
              {active === chat && <Check size={14} aria-hidden />}
              <span>
                <MatchedTitle title={chat.title} term={term} />
              </span>
              {confirmId !== chat.id && (
                <small>
                  <TimeDelta
                    endDate={chat.updatedAt}
                    format="compact"
                    showTimestampTooltip={false}
                  />
                </small>
              )}
            </button>
            {remove &&
              (confirmId === chat.id ? (
                <>
                  <button
                    type="button"
                    className="Assistant__Confirm"
                    onClick={() => {
                      setConfirmId(undefined)
                      remove(chat.id)
                    }}
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    aria-label="Cancel deletion"
                    onClick={() => setConfirmId(undefined)}
                  >
                    <X size={14} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="Assistant__Delete"
                  aria-label={`Delete chat: ${chat.title}`}
                  onClick={() => setConfirmId(chat.id)}
                >
                  <Trash2 size={14} />
                </button>
              ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export function AssistantStart({
  chats,
  term,
  onAsk,
  onSelect
}: {
  chats: AssistantState['chats']
  term: string
  onAsk: (question: string) => void
  onSelect: (id?: string) => void
}) {
  if (term) {
    const text = term.toLowerCase()
    const matches = chats.filter(chat => chat.title.toLowerCase().includes(text))
    const suggestions =
      text.length < 2 || matches.length >= 2
        ? []
        : prompts
            .filter(
              prompt =>
                prompt.toLowerCase().includes(text) &&
                prompt.toLowerCase() !== text &&
                !matches.some(chat => chat.title.toLowerCase() === prompt.toLowerCase())
            )
            .slice(0, matches.length ? 1 : 2)
    return (
      <>
        <RecentChats chats={matches} term={text} onSelect={onSelect} />
        <AssistantExamples onAsk={onAsk} suggestions={suggestions} />
      </>
    )
  }
  return (
    <div className="Assistant__Start">
      <header>
        <Sparkles size={15} />
        <strong>Platform AI</strong>
        <button type="button" onClick={() => onSelect()}>
          <Plus size={15} /> New chat
        </button>
      </header>
      {chats.length ? (
        <RecentChats chats={chats} onSelect={onSelect} />
      ) : (
        <AssistantExamples onAsk={onAsk} />
      )}
    </div>
  )
}

type Props = Omit<AssistantState, 'submit'> & {
  onAsk: (question: string) => void
  onClose: () => void
  expanded: boolean
  onExpand: () => void
  onMove: (position: { left: number; top: number }) => void
}

export default function Assistant({
  messages,
  pending,
  error,
  chats,
  active,
  select,
  remove,
  stop,
  expanded,
  onExpand,
  onMove,
  draft,
  onDraftChange,
  onAsk,
  onClose
}: Props) {
  const feed = useRef<HTMLDivElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const readingHistory = useRef(false)
  const activeId = active?.id
  const scrollPositions = useRef(new Map<string, number>())
  const [historyOpen, setHistoryOpen] = useState(false)
  const showHistory = historyOpen && chats.length > 0
  const trigger = useRef<HTMLButtonElement>(null)
  const dropdown = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!showHistory) return
    const selected = dropdown.current?.querySelector<HTMLElement>('[aria-current="true"]')
    selected?.scrollIntoView({ block: 'nearest' })
  }, [showHistory])
  useEffect(() => {
    if (!showHistory) return
    function dismiss(event: Event) {
      const target = event.target
      if (
        target instanceof Node &&
        !trigger.current?.contains(target) &&
        !dropdown.current?.contains(target)
      ) {
        setHistoryOpen(false)
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setHistoryOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', handleEscape, true)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', handleEscape, true)
    }
  }, [showHistory])
  function openChat(id?: string) {
    select(id)
    setHistoryOpen(false)
    composer.current?.setCustomValidity('')
    if (!window.matchMedia('(pointer: coarse)').matches)
      composer.current?.focus({ preventScroll: true })
  }
  const ExpandIcon = expanded ? Minimize2 : Maximize2
  const drag = useDrag(({ offset: [left, top] }) => onMove({ left, top }), {
    enabled: expanded,
    from: () => {
      const bounds = feed.current?.parentElement?.getBoundingClientRect()
      return [
        (bounds?.left ?? 0) - (window.visualViewport?.offsetLeft ?? 0),
        (bounds?.top ?? 0) - (window.visualViewport?.offsetTop ?? 0)
      ]
    },
    keyboardDisplacement: 24
  })
  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) {
      composer.current?.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    if (pending) void loadAnswer().catch(() => undefined)
  }, [pending])
  useLayoutEffect(() => {
    const list = feed.current
    if (!list) return
    const saved = activeId ? scrollPositions.current.get(activeId) : undefined
    readingHistory.current = saved !== undefined
    if (saved !== undefined) list.scrollTop = saved
  }, [activeId])
  useLayoutEffect(() => {
    const list = feed.current
    if (!list) return
    if (readingHistory.current || (!messages.length && !pending && !error)) return
    const showTurn = () => {
      const last = list.lastElementChild
      if (last instanceof HTMLElement && !readingHistory.current) {
        list.scrollTop = last.offsetTop
      }
    }
    showTurn()
    const observer = new ResizeObserver(showTurn)
    if (list.lastElementChild) observer.observe(list.lastElementChild)
    return () => observer.disconnect()
  }, [pending, messages, error])

  return (
    <>
      <header className="Assistant__Header">
        <div
          {...drag()}
          className="Assistant__Handle"
          role={expanded ? 'group' : undefined}
          aria-label={expanded ? 'Move chat with arrow keys' : undefined}
          tabIndex={expanded ? 0 : undefined}
        >
          {expanded ? <GripVertical size={16} aria-hidden /> : <Sparkles size={15} aria-hidden />}
        </div>
        <button
          type="button"
          className="Assistant__Switch"
          ref={trigger}
          aria-label="Recent chats"
          aria-controls={showHistory ? 'assistant-history' : undefined}
          aria-expanded={showHistory}
          disabled={!chats.length}
          onClick={() => setHistoryOpen(!showHistory)}
          onKeyDown={event => {
            if (event.key !== 'ArrowDown') return
            event.preventDefault()
            setHistoryOpen(true)
            requestAnimationFrame(() => {
              const menu = dropdown.current
              const selected = menu?.querySelector<HTMLButtonElement>('[aria-current="true"]')
              const target = selected ?? menu?.querySelector('button')
              target?.focus()
            })
          }}
        >
          <strong
            onPointerEnter={event => {
              const label = event.currentTarget
              label.title = label.scrollWidth > label.clientWidth ? (label.textContent ?? '') : ''
            }}
          >
            {active?.title ?? 'Platform AI'}
          </strong>
          {!!chats.length && <ChevronDown size={14} />}
        </button>
        {!!chats.length && (
          <div
            className="Assistant__Dropdown"
            hidden={!showHistory}
            inert={!showHistory}
            ref={dropdown}
            id="assistant-history"
          >
            <RecentChats
              key={String(showHistory)}
              chats={chats}
              active={active}
              onSelect={openChat}
              remove={id => {
                scrollPositions.current.delete(id)
                if (chats.length === 1) setHistoryOpen(false)
                remove(id)
              }}
            />
          </div>
        )}
        <button type="button" aria-label="New chat" title="New chat" onClick={() => openChat()}>
          <Plus size={17} />
        </button>
        <button
          type="button"
          aria-label={expanded ? 'Collapse chat' : 'Expand chat'}
          onClick={onExpand}
        >
          <ExpandIcon size={15} />
        </button>
        <button type="button" aria-label="Close assistant" onClick={onClose}>
          <X size={17} />
        </button>
      </header>
      <div
        key={active?.id ?? 'new'}
        className="Assistant__Feed"
        ref={feed}
        role="log"
        aria-label="Conversation"
        onScroll={event => {
          const list = event.currentTarget
          readingHistory.current = list.scrollHeight - list.scrollTop - list.clientHeight > 8
          if (active) {
            if (readingHistory.current) scrollPositions.current.set(active.id, list.scrollTop)
            else scrollPositions.current.delete(active.id)
          }
        }}
      >
        {!chats.length && <AssistantExamples onAsk={onAsk} />}
        {messages.map(
          (message, index) =>
            message.role === 'user' && (
              <div key={`${index}:${message.content}`}>
                <p className="Assistant__Question">{message.content}</p>
                <Suspense fallback={<span role="status">Formatting answer…</span>}>
                  <AssistantAnswer text={messages[index + 1]?.content ?? ''} />
                </Suspense>
              </div>
            )
        )}
        {pending && (
          <div>
            <p className="Assistant__Question">{pending}</p>
            <span role="status">Waiting for the assistant…</span>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <form
        className="Assistant__Composer"
        onSubmit={event => {
          event.preventDefault()
          if (pending) {
            stop()
            return
          }
          const query = draft.trim()
          if (!query || !composer.current || !validateInput(composer.current)) return
          readingHistory.current = false
          if (active) scrollPositions.current.delete(active.id)
          onAsk(query)
          composer.current?.focus({ preventScroll: true })
        }}
      >
        <textarea
          ref={composer}
          readOnly={!!pending}
          aria-label="Question"
          rows={1}
          maxLength={1000}
          placeholder={messages.length || pending ? 'Ask a follow-up…' : 'Ask about Dash…'}
          value={draft}
          onChange={event => {
            event.currentTarget.setCustomValidity('')
            onDraftChange(event.currentTarget.value)
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              if (!pending) event.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <button
          type="submit"
          formNoValidate={!!pending}
          aria-label={pending ? 'Stop' : 'Send'}
          disabled={!pending && !draft.trim()}
        >
          {pending ? <Square size={14} /> : <ArrowUp size={18} />}
        </button>
      </form>
    </>
  )
}
