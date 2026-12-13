import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useTheme } from '@/context/ThemeContext'
import { BootScreen } from '@/hive/HiveBoot'
import { loadAccount, signOut, type AccountState } from './account'
import { NoAccessPage, SignInPage } from './SignInPage'

const HivePage = lazy(() => import('@/hive/HivePage'))

/** /hive: the workspace, for the owner and admins. */
function Workspace() {
  // Hive wears the person's own look (theme/look.ts hiveLook).
  const { setHiveScope } = useTheme()
  useEffect(() => {
    setHiveScope(true)
    return () => setHiveScope(false)
  }, [setHiveScope])
  return (
    <Suspense fallback={<BootScreen />}>
      <HivePage />
    </Suspense>
  )
}

export default function App() {
  const [account, setAccount] = useState<AccountState | null>(null)
  const [failed, setFailed] = useState('')
  const refresh = useCallback(() => {
    setFailed('')
    loadAccount()
      .then(setAccount)
      .catch((e: Error) => setFailed(e.message))
  }, [])
  useEffect(refresh, [refresh])

  if (failed || !account) {
    return (
      <BrowserRouter>
        <BootScreen failed={failed || undefined} />
      </BrowserRouter>
    )
  }
  const { user } = account
  const gate = !user ? (
    <SignInPage setup={account.setup} signup={account.signup} onDone={refresh} />
  ) : !user.mayHive ? (
    <NoAccessPage username={user.username} onSignOut={() => void signOut().then(refresh)} />
  ) : (
    <Workspace />
  )
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/hive/*" element={gate} />
        <Route path="*" element={<Navigate to="/hive" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
