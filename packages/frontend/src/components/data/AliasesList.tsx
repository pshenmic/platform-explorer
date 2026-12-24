'use client'

import { useState } from 'react'
import type { Alias as AliasModel } from '../../types'
import { Ban, Check, CircleHelp, Clock, Lock, Trash2 } from 'lucide-react'
import { Alias, TimeDelta } from './index'
import { Badge } from '../ui/Badge'
import { Tooltip } from '../ui/Tooltips'
import { ChevronIcon } from '../ui/icons'
import { SmoothSize } from '../ui/containers'
import './AliasesList.css'

interface AliasesListProps {
  aliases?: AliasModel[]
  smallCount?: number
}

const statuses = {
  ok: { label: 'Active', color: 'green', icon: Check, hint: 'Owned by this identity.' },
  pending: { label: 'Pending', color: 'orange', icon: Clock, hint: 'Waiting for a vote.' },
  locked: { label: 'Locked', color: 'red', icon: Lock, hint: 'This name is locked.' },
  deleted: {
    label: 'Deleted',
    color: 'dimGray',
    icon: Trash2,
    hint: 'The owner released this name.'
  },
  tombstoned: {
    label: 'Tombstoned',
    color: 'red',
    icon: Ban,
    hint: 'This name is permanently retired.'
  },
  unknown: { label: 'Unknown', color: 'dimGray', icon: CircleHelp, hint: 'Status unavailable.' }
}

function AliasesList({ aliases = [], smallCount = 5 }: AliasesListProps) {
  const [showAll, setShowAll] = useState(false)

  const sorted = [...aliases].sort(
    (first, second) => Number(second.status === 'ok') - Number(first.status === 'ok')
  )
  const visible = showAll ? sorted : sorted.slice(0, smallCount)

  return (
    <div className={'AliasesList'}>
      <SmoothSize className={'AliasesList__SmoothSize'}>
        <div className={'AliasesList__ItemsContainer'}>
          {visible.map(alias => {
            const status = Object.hasOwn(statuses, alias.status)
              ? statuses[alias.status as keyof typeof statuses]
              : statuses.unknown
            const Icon = status.icon
            return (
              <div
                className="AliasesList__Item"
                key={`${alias.alias}:${alias.txHash ?? alias.timestamp}`}
              >
                <Alias ellipsis={false}>{alias.alias}</Alias>
                <Tooltip content={status.hint} placement="top">
                  <Badge
                    className="AliasesList__Status"
                    colorScheme={status.color}
                    size="xs"
                    tabIndex={0}
                  >
                    <Icon size={12} aria-hidden="true" />
                    {status.label}
                  </Badge>
                </Tooltip>
                <span className="AliasesList__Age">
                  {alias.timestamp && (
                    <>
                      Added <TimeDelta endDate={alias.timestamp} />
                    </>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      </SmoothSize>

      {aliases.length > smallCount && (
        <button
          type={'button'}
          aria-expanded={showAll}
          onClick={() => setShowAll(!showAll)}
          className={`AliasesList__ShowMoreButton ${showAll ? 'AliasesList__ShowMoreButton--Less' : ''}`}
        >
          {showAll ? 'Show less' : `Show ${aliases.length - smallCount} more`}
          <ChevronIcon
            className={`AliasesList__Chevron ${showAll ? 'AliasesList__Chevron--Up' : ''}`}
          />
        </button>
      )}
    </div>
  )
}

export default AliasesList
