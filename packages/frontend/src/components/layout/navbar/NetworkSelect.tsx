'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Dropdown from './Dropdown'
import { networks } from '../../../constants/networks'
import { useActiveNetwork } from 'src/contexts'
import { useOutsideClick } from '../../../hooks/useOutsideClick'
import { currentProvider, type ApiProvider } from '../../../util/apiProvider'

import './NetworkSelect.css'

function NetworkSelect() {
  const { name: network } = useActiveNetwork()
  const [menu, setMenu] = useState<'hover' | 'open' | null>(null)
  const open = menu !== null
  const [provider, setProvider] = useState<ApiProvider>('Official')
  const rootRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const cancelClose = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
  }, [])

  const close = useCallback(() => setMenu(null), [])
  useOutsideClick({ ref: rootRef, handler: close, enabled: open })

  const scheduleClose = () => {
    if (menu !== 'hover') return
    cancelClose()
    closeTimer.current = setTimeout(() => {
      if (!rootRef.current?.matches(':focus-within')) close()
    }, 220)
  }

  useEffect(() => {
    setProvider(currentProvider)
    return cancelClose
  }, [cancelClose])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      close()
      if (rootRef.current?.contains(document.activeElement)) buttonRef.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, close])

  return (
    <div
      ref={rootRef}
      className={'NetworkSelect'}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) close()
      }}
      onPointerEnter={event => {
        if (event.pointerType !== 'mouse') return
        cancelClose()
        if (!open) setMenu('hover')
      }}
      onPointerLeave={event => {
        if (event.pointerType === 'mouse') scheduleClose()
      }}
    >
      <button
        ref={buttonRef}
        type={'button'}
        className={'NetworkSelect__Button'}
        aria-expanded={open}
        aria-label={`Network: ${network}, API: ${provider}`}
        onClick={() => {
          cancelClose()
          setMenu(menu === 'open' ? null : 'open')
        }}
      >
        {network || ''}
        <svg
          className={`NetworkSelect__Button--Arrow${open ? ' NetworkSelect__Button--ArrowActive' : ''}`}
          width={'10'}
          height={'6'}
          viewBox={'0 0 10 6'}
          fill={'none'}
          aria-hidden={'true'}
        >
          <path
            d={'M1 5L5 1L9 5'}
            stroke={'currentColor'}
            strokeWidth={'1.5'}
            strokeLinecap={'round'}
            strokeLinejoin={'round'}
          />
        </svg>
      </button>
      <div
        className={`NetworkSelect__DropdownWrapper${open ? ' NetworkSelect__DropdownWrapperActive' : ''}`}
        role={'group'}
        aria-label={'Network and API provider'}
      >
        <Dropdown active={network} data={networks} provider={provider} open={open} />
      </div>
    </div>
  )
}

export default NetworkSelect
