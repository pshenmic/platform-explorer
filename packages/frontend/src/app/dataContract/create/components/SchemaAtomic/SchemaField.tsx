import CodeMirror from '@uiw/react-codemirror'
import { json } from '@codemirror/lang-json'
import { editorTheme, useEditorTheme } from 'src/components/data/editorTheme'
import { useSchema } from '../../SchemaProvider'

interface SchemaFieldProps {
  className?: string
}

export const SchemaField = ({ className }: SchemaFieldProps) => {
  const { value, handleChange } = useSchema()
  const theme = useEditorTheme()

  return (
    <CodeMirror
      className={className}
      value={value}
      onChange={handleChange}
      extensions={[json(), editorTheme]}
      theme={theme}
      basicSetup={{
        lineNumbers: true,
        foldGutter: true,
        highlightActiveLine: true,
        highlightActiveLineGutter: true,
        bracketMatching: true,
        autocompletion: false,
        indentOnInput: true
      }}
      height="calc(100vh - 720px)"
      minHeight="200px"
    />
  )
}
