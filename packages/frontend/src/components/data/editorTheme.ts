import { oneDark } from '@codemirror/theme-one-dark'
import { defaultLightThemeOption } from '@uiw/react-codemirror'
import { EditorView } from '@codemirror/view'
import { useTheme } from 'next-themes'

export function useEditorTheme() {
  const { theme } = useTheme()
  return theme === 'light' ? defaultLightThemeOption : oneDark
}

export const editorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'var(--pe-color-surface)',
    border: '1px solid var(--pe-color-divider)',
    borderRadius: '0.375rem',
    overflow: 'hidden',
    fontSize: '12px'
  },
  '.cm-gutters': {
    backgroundColor: 'var(--pe-color-panel)',
    borderRight: '1px solid var(--pe-color-divider)',
    color: 'var(--pe-color-fg-muted)'
  },
  '.cm-activeLineGutter': { backgroundColor: 'transparent' },
  '.cm-activeLine': { backgroundColor: 'var(--pe-color-white-alpha-200)' },
  '.cm-content': { caretColor: 'var(--pe-color-fg)' },
  '&.cm-focused .cm-cursor': { borderLeftColor: 'var(--pe-color-fg)' }
})
