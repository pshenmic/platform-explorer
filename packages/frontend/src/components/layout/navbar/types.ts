export type BreakpointKey = 'base' | 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl'

export interface NavMenuItem {
  title: string
  href?: string
  disabled?: boolean
  submenuItems?: NavMenuItem[]
}
