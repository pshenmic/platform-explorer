'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { useOutsideClick } from '../../../hooks/useOutsideClick'
import { Breadcrumbs } from '../../breadcrumbs/Breadcrumbs'
import { breadcrumbsActiveRoutes } from '../../breadcrumbs/routes'
import { PlatformExplorerLetters } from '../../ui/icons/PlatformExplorerLogoColor'
import NetworkSelect from './NetworkSelect'
import NavItem from './NavItem'
import type { NavMenuItem } from './types'
import './Navbar.css'

const HeroSearch = dynamic(() => import('../../../app/home/HeroSearch'))
const NavbarMobileMenu = dynamic(() => import('./NavbarMobileMenu'), { ssr: false })

const menuItems: NavMenuItem[] = [
  { title: 'Blocks', href: '/blocks' },
  { title: 'Transactions', href: '/transactions' },
  { title: 'Validators', href: '/validators' },
  {
    title: 'Platform',
    submenuItems: [
      { title: 'Identities', href: '/identities' },
      { title: 'Data Contracts', href: '/dataContracts' },
      { title: 'Tokens', href: '/tokens' }
    ]
  },
  {
    title: 'DPNS',
    submenuItems: [
      { title: 'Marketplace', disabled: true },
      { title: 'Contested Resources', href: '/contestedResources' },
      { title: 'Masternode votes', href: '/masternodeVotes' }
    ]
  },
  {
    title: 'Developers',
    submenuItems: [
      { title: 'API', href: '/api' },
      { title: 'Create Data Contract', href: '/dataContract/create' },
      { title: 'Create Token', href: '/tokens/create' },
      { title: 'Broadcast Transaction', href: '/developers/broadcast' }
    ]
  }
]

function Navbar() {
  const pathname = usePathname()
  return <Navigation key={pathname} pathname={pathname} />
}

function Navigation({ pathname }: { pathname: string }) {
  const displayBreadcrumbs = breadcrumbsActiveRoutes.some(route => pathname.includes(route))
  const [isMobileMenuOpen, setMobileMenuOpen] = useState(false)
  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), [])
  const burgerRef = useRef<HTMLButtonElement>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const searchRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!isMobileMenuOpen) return
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMobileMenu()
        burgerRef.current?.focus()
      }
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [isMobileMenuOpen, closeMobileMenu])

  useOutsideClick({
    ref: searchRef,
    enabled: searchOpen,
    handler: event => {
      if (!(event.target instanceof Element && event.target.closest('.Assistant'))) {
        setSearchOpen(false)
      }
    }
  })

  return (
    <div className="NavbarShell">
      <div className="NavbarStub" />
      <header className="Navbar">
        <div className="Navbar__Left">
          <Link className="Navbar__Logo" href="/" aria-label="Platform Explorer home">
            <PlatformExplorerLetters />
          </Link>
          <button
            type={'button'}
            className={'Navbar__Burger'}
            aria-label={isMobileMenuOpen ? 'Close Menu' : 'Open Menu'}
            aria-expanded={isMobileMenuOpen}
            onClick={event => {
              event.stopPropagation()
              setMobileMenuOpen(!isMobileMenuOpen)
            }}
            ref={burgerRef}
          >
            {isMobileMenuOpen ? (
              <svg width={'14'} height={'14'} viewBox={'0 0 10 10'} aria-hidden={'true'}>
                <path
                  d={'M1 1L9 9M9 1L1 9'}
                  stroke={'currentColor'}
                  strokeWidth={'1.5'}
                  strokeLinecap={'round'}
                />
              </svg>
            ) : (
              <svg width={'18'} height={'18'} viewBox={'0 0 24 24'} aria-hidden={'true'}>
                <path fill={'currentColor'} d={'M3 6h18v2H3V6zm0 5h18v2H3v-2zm0 5h18v2H3v-2z'} />
              </svg>
            )}
          </button>
        </div>
        <nav className="Navbar__Menu" aria-label="Main">
          {menuItems.map(item => (
            <NavItem key={item.title} item={item} />
          ))}
        </nav>
        <div className="Navbar__Right">
          <div className="Navbar__NetworkSelectContainer">
            <NetworkSelect />
          </div>
          {pathname !== '/' && (
            <div
              ref={searchRef}
              onKeyDown={event => {
                if (event.key === 'Escape' && !event.defaultPrevented) {
                  setSearchOpen(false)
                  triggerRef.current?.focus()
                }
              }}
            >
              <button
                type="button"
                ref={triggerRef}
                className="Navbar__SearchToggle"
                aria-label={searchOpen ? 'Close search' : 'Open search'}
                aria-expanded={searchOpen}
                onClick={() => setSearchOpen(!searchOpen)}
              >
                {searchOpen ? <X size={19} /> : <Search size={19} />}
              </button>
              {searchOpen && (
                <div className="Navbar__SearchPanel">
                  <HeroSearch focusOnMount />
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {isMobileMenuOpen ? (
        <NavbarMobileMenu
          items={menuItems}
          isOpen={true}
          onClose={closeMobileMenu}
          burgerRef={burgerRef}
        />
      ) : null}

      {displayBreadcrumbs && <Breadcrumbs />}
    </div>
  )
}

export default Navbar
