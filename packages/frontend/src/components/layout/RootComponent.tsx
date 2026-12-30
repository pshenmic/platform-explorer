'use client'

import type { ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { NuqsAdapter } from 'nuqs/adapters/next/app'
import {
  NetworkProvider,
  BreadcrumbsProvider,
  ThemeProvider,
  ModalProvider,
  WalletProvider,
  QueryProvider,
  TooltipProvider
} from 'src/contexts'
import Background from './Background'
import Navbar from './navbar/Navbar'
import AssistantWidget from '../../app/home/AssistantWidget'

const Footer = dynamic(() => import('./footer'), { ssr: false })

interface RootComponentProps {
  children?: ReactNode
}

export default function RootComponent({ children }: RootComponentProps) {
  return (
    <NuqsAdapter>
      <NetworkProvider>
        <QueryProvider>
          <WalletProvider>
            <ThemeProvider>
              <TooltipProvider>
                <ModalProvider>
                  <Background />
                  <BreadcrumbsProvider>
                    <Navbar />
                    <main>{children}</main>
                  </BreadcrumbsProvider>
                  <Footer />
                  <AssistantWidget />
                </ModalProvider>
              </TooltipProvider>
            </ThemeProvider>
          </WalletProvider>
        </QueryProvider>
      </NetworkProvider>
    </NuqsAdapter>
  )
}
