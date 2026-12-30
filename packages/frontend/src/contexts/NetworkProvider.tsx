'use client'

import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { activeNetwork, NETWORK_OPTIONS } from 'src/constants/networks'
import type { NetworkOption } from 'src/constants/networks'

// Re-exported for backward compatibility — `NetworkOption` now lives in constants/networks.
export type { NetworkOption }

const network = NETWORK_OPTIONS[activeNetwork]
const NetworkContext = createContext<NetworkOption>(network)

interface NetworkProviderProps {
  children: ReactNode
}

export const NetworkProvider = ({ children }: NetworkProviderProps) => {
  return <NetworkContext.Provider value={network}>{children}</NetworkContext.Provider>
}

export const useActiveNetwork = (): NetworkOption => useContext(NetworkContext)
