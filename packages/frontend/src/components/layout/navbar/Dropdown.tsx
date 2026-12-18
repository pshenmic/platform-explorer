'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import type { NetworkOption } from '../../../constants/networks'
import {
  checkProvider,
  providerNames,
  providers,
  switchProvider,
  type ApiProvider
} from '../../../util/apiProvider'

interface DropdownProps {
  active?: string
  data?: NetworkOption[]
  provider: ApiProvider
  open: boolean
}

function ProviderOption({
  name,
  active,
  open,
  onSelect
}: {
  name: ApiProvider
  active: boolean
  open: boolean
  onSelect: () => void
}) {
  const { data, isFetching, isError, isPaused } = useQuery({
    queryKey: ['providerStatus', providers[name]],
    queryFn: () => checkProvider(name),
    enabled: open,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false
  })
  const state = isPaused || isError ? 'Unavailable' : isFetching ? 'Checking' : data?.state
  return (
    <button
      type="button"
      className={`InternalNavigation__Item InternalNavigation__Provider${active ? ' is-active' : ''}`}
      aria-label={name}
      aria-describedby={`provider-${name}`}
      aria-pressed={active}
      disabled={data?.state === 'Wrong network'}
      onClick={active ? undefined : onSelect}
    >
      <span>
        {name}
        {active && <Check size={15} aria-hidden />}
      </span>
      <small id={`provider-${name}`} className="InternalNavigation__Status" aria-busy={isFetching}>
        <span data-state={state}>{state}</span>
        {open && state === 'Checking' && !data?.api && (
          <span className="InternalNavigation__Placeholder" aria-hidden>
            <span className="pe-LoadingLine" />
            <span className="pe-LoadingLine" />
            <span className="pe-LoadingLine" />
          </span>
        )}
        {!isError && !isPaused && data?.api && (
          <span>
            v{data.api.version} · #{data.api.block.height} · {data.latency} ms
          </span>
        )}
      </small>
    </button>
  )
}

function Dropdown({ active, data, provider, open }: DropdownProps) {
  const [storageError, setStorageError] = useState(false)
  return (
    <div className={'InternalNavigation'}>
      <span className={'InternalNavigation__Label'}>Network</span>
      {(data ?? []).map(item => {
        const isActive = active === item.name
        const href = item.explorerBaseUrl
        const className =
          'InternalNavigation__Item' +
          (isActive ? ' is-active' : '') +
          (item.disabled ? ' is-disabled' : '')

        if (isActive || item.disabled || !href) {
          return (
            <span
              key={item.name}
              className={className}
              aria-current={isActive ? 'true' : undefined}
            >
              {item.name}
              {isActive && <Check size={15} aria-hidden />}
              {item.subname ? <small>{item.subname}</small> : null}
            </span>
          )
        }

        return (
          <a key={item.name} className={className} href={href}>
            {item.name}
            {item.subname ? <small>{item.subname}</small> : null}
          </a>
        )
      })}
      <span className={'InternalNavigation__Label'}>API provider</span>
      {providerNames.map(name => (
        <ProviderOption
          key={name}
          name={name}
          active={provider === name}
          open={open}
          onSelect={() => {
            try {
              switchProvider(name)
            } catch {
              setStorageError(true)
            }
          }}
        />
      ))}
      {storageError && (
        <small className={'InternalNavigation__Note'} role="status">
          Enable site storage to switch API.
        </small>
      )}
    </div>
  )
}

export default Dropdown
