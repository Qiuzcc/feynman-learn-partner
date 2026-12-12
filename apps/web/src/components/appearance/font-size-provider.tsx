import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

export const FONT_SIZE_STORAGE_KEY = 'mastra-demo.font-size'

export type FontSizePreference = 'small' | 'standard' | 'large'

type FontSizeContextValue = {
  fontSize: FontSizePreference
  setFontSize: (next: FontSizePreference) => void
}

const FontSizeContext = createContext<FontSizeContextValue | null>(null)

function normalizeFontSize(value: string | null): FontSizePreference {
  return value === 'small' || value === 'large' ? value : 'standard'
}

function readStoredFontSize(): FontSizePreference {
  try {
    return normalizeFontSize(localStorage.getItem(FONT_SIZE_STORAGE_KEY))
  } catch {
    return 'standard'
  }
}

function applyFontSize(fontSize: FontSizePreference) {
  document.documentElement.dataset.fontSize = fontSize
}

export function FontSizeProvider({ children }: { children: ReactNode }) {
  const [fontSize, setFontSizeState] = useState<FontSizePreference>(
    readStoredFontSize,
  )

  useEffect(() => {
    applyFontSize(fontSize)
  }, [fontSize])

  function setFontSize(next: FontSizePreference) {
    applyFontSize(next)
    try {
      localStorage.setItem(FONT_SIZE_STORAGE_KEY, next)
    } catch {
      // The in-memory preference still works when storage is unavailable.
    }
    setFontSizeState(next)
  }

  return (
    <FontSizeContext.Provider value={{ fontSize, setFontSize }}>
      {children}
    </FontSizeContext.Provider>
  )
}

export function useFontSize(): FontSizeContextValue {
  const value = useContext(FontSizeContext)
  if (!value) {
    throw new Error('useFontSize 必须在 FontSizeProvider 内使用')
  }
  return value
}
