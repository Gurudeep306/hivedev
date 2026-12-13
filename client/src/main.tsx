import { StrictMode } from 'react'
import { MotionConfig } from 'motion/react'
import { createRoot } from 'react-dom/client'
import { applyTone } from './theme/tone'
import { applyMaterial } from './theme/material'
// Self-hosted default typefaces (no third-party font requests). Any other
// font the person picks is loaded on demand — see theme/fontLoaders.ts.
import '@fontsource-variable/geist'
import '@fontsource-variable/jetbrains-mono'
import '@fontsource-variable/newsreader/opsz.css'
import './index.css'
import './styles/reading.css'
import './styles/reader.css'
import './styles/search.css'
import './styles/journal.css'
import 'virtual:nexora-theme.css'
import './theme/styles.css'
import './theme/themes.css'
import './theme/personal.css'
import { loadCodeFont, loadUiFont } from './theme/fontLoaders'
import App from './App'
import { ToastProvider } from './components/ui'
import { ThemeProvider } from './context/ThemeContext'

// The first-paint script has already put the chosen fonts on <html>; start
// fetching them now, before React renders.
void loadUiFont(document.documentElement.dataset.font ?? '')
void loadCodeFont(document.documentElement.dataset.codeFont ?? '')

// The chosen theme tone and box material for each mode (Appearance).
applyTone()
applyMaterial()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Every motion animation honours the reduced-motion setting. */}
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </ThemeProvider>
    </MotionConfig>
  </StrictMode>,
)
