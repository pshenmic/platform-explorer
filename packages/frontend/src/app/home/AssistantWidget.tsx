'use client'

import dynamic from 'next/dynamic'
import { useRef, useState } from 'react'
import { ChevronDown, Sparkles } from 'lucide-react'
import { useActiveNetwork } from '../../contexts'
import './AssistantWidget.css'

const Assistant = dynamic(() => import('./Assistant'), { ssr: false })

export default function AssistantWidget() {
  const { name } = useActiveNetwork()
  const [state, setState] = useState<'open' | 'closed' | 'ready' | null>(null)
  const open = state === 'open'
  const ready = state === 'ready'
  const trigger = useRef<HTMLButtonElement>(null)
  if (name !== 'testnet') return null

  function minimize() {
    setState('closed')
    trigger.current?.focus({ preventScroll: true })
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="AssistantWidget"
        aria-label={open ? 'Minimize chat' : 'Ask AI'}
        aria-expanded={open}
        data-ready={ready || undefined}
        aria-describedby={ready ? 'assistant-notification' : undefined}
        aria-controls={open ? 'assistant-chat' : undefined}
        onClick={() => setState(open ? 'closed' : 'open')}
      >
        <span aria-hidden>
          <Sparkles size={21} />
          Ask AI
        </span>
        <ChevronDown size={24} aria-hidden />
      </button>
      <span id="assistant-notification" role="status" className="AssistantWidget__Notification">
        {ready && 'Answer ready'}
      </span>
      {state !== null && (
        <Assistant
          network={name}
          open={open}
          trigger={trigger}
          onClose={minimize}
          onAnswer={() => setState(current => (current === 'closed' ? 'ready' : current))}
        />
      )}
    </>
  )
}
