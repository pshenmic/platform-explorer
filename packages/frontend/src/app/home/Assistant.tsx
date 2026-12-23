import { lazy, Suspense, useEffect, useLayoutEffect, useRef } from 'react'
import { useDrag } from '@use-gesture/react'
import {
  ArrowUp,
  ArrowUpRight,
  GripVertical,
  Maximize2,
  Minimize2,
  Sparkles,
  Square,
  Trash2,
  X
} from 'lucide-react'
import { validateInput } from './heroQuery'
import type { useAssistant } from './useAssistant'
import './Assistant.css'

const loadAnswer = () => import('./AssistantAnswer')
const AssistantAnswer = lazy(loadAnswer)

const examples = [
  'What is the current epoch?',
  'Show rewards for the last week',
  'Compare daily transactions'
]

export function AssistantExamples({ onAsk }: { onAsk: (question: string) => void }) {
  return (
    <div className="Assistant__Examples">
      {examples.map(example => (
        <button key={example} type="button" onClick={() => onAsk(example)}>
          {example}
          <ArrowUpRight size={15} aria-hidden />
        </button>
      ))}
    </div>
  )
}

type Props = Pick<
  ReturnType<typeof useAssistant>,
  'messages' | 'pending' | 'error' | 'stop' | 'clear'
> & {
  onAsk: (question: string) => void
  onClose: () => void
  expanded: boolean
  onExpand: () => void
  onMove: (position: { left: number; top: number }) => void
  draft: string
  onDraftChange: (value: string) => void
}

export default function Assistant({
  messages,
  pending,
  error,
  clear,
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
    if (pending || error || !messages.length) readingHistory.current = false
    if (readingHistory.current) return
    const showTurn = () => {
      const last = list.lastElementChild
      if (last instanceof HTMLElement && !readingHistory.current) {
        list.scrollTop = last.offsetTop
      }
    }
    showTurn()
    const observer = new ResizeObserver(showTurn)
    for (const turn of list.children) observer.observe(turn)
    return () => observer.disconnect()
  }, [pending, messages, error])

  return (
    <>
      <header>
        <div
          {...drag()}
          className="Assistant__Handle"
          role={expanded ? 'group' : undefined}
          aria-label={expanded ? 'Move chat with arrow keys' : undefined}
          tabIndex={expanded ? 0 : undefined}
          title={expanded ? 'Drag to move or use arrow keys' : undefined}
        >
          {expanded ? <GripVertical size={16} aria-hidden /> : <Sparkles size={15} aria-hidden />}
          <strong>Platform AI</strong>
          <span>Testnet</span>
        </div>
        {!pending && (messages.length > 0 || error) && (
          <button type="button" aria-label="Clear conversation" onClick={clear}>
            <Trash2 size={15} />
          </button>
        )}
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
        className="Assistant__Feed"
        ref={feed}
        role="log"
        aria-label="Conversation"
        onScroll={event => {
          const list = event.currentTarget
          readingHistory.current = list.scrollHeight - list.scrollTop - list.clientHeight > 8
        }}
      >
        {!messages.length && !pending && !error && <AssistantExamples onAsk={onAsk} />}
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
          onDraftChange('')
          onAsk(query)
          composer.current?.focus({ preventScroll: true })
        }}
      >
        <textarea
          ref={composer}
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
