'use client'

import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { activeNetwork, NETWORK_OPTIONS, NETWORKS_ENUM } from 'src/constants/networks'
import type { NetworkOption } from 'src/constants/networks'

// Re-exported for backward compatibility — `NetworkOption` now lives in constants/networks.
export type { NetworkOption }

const NetworkContext = createContext<NetworkOption>(NETWORK_OPTIONS[NETWORKS_ENUM.TESTNET])

interface NetworkProviderProps {
  children: ReactNode
}

export const NetworkProvider = ({ children }: NetworkProviderProps) => {
  return (
    <NetworkContext.Provider value={NETWORK_OPTIONS[activeNetwork]}>
      {children}
    </NetworkContext.Provider>
  )
}

export const useActiveNetwork = (): NetworkOption => useContext(NetworkContext)
