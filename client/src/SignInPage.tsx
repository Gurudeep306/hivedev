import { useState, type FormEvent } from 'react'
import { Button, Field, Input } from '@/components/ui'
import { HiveLogo } from '@/hive/HiveLogo'
import { register, signIn } from './account'

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-bg-app px-4 py-10 text-text-primary">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <HiveLogo size={40} />
          <h1 className="m-0 text-2xl font-semibold tracking-tight">{title}</h1>
        </div>
        {children}
      </div>
    </main>
  )
}

/**
 * Sign in, or register. The very first account becomes the owner; later
 * accounts see nothing until the owner makes them an admin.
 */
export function SignInPage({ setup, signup, onDone }: { setup: boolean; signup: boolean; onDone: () => void }) {
  const [mode, setMode] = useState<'in' | 'up'>(setup ? 'up' : 'in')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const r = mode === 'in' ? await signIn(username, password) : await register(username, password)
    setBusy(false)
    if (r.ok) onDone()
    else setError(r.error || 'That did not work')
  }

  const title = setup ? 'Set up Hive' : mode === 'in' ? 'Sign in to Hive' : 'Create an account'
  return (
    <Frame title={title}>
      {setup && <p className="mb-6 text-center text-sm text-text-secondary">No one has an account yet. The account you create now is the owner.</p>}
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Field label="Username">
          <Input autoComplete="username" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={32} />
        </Field>
        <Field label="Password" hint={mode === 'up' ? 'At least 6 characters' : undefined}>
          <Input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
        </Field>
        {error && (
          <p role="alert" className="m-0 text-sm text-state-error">
            {error}
          </p>
        )}
        <Button type="submit" loading={busy} className="w-full">
          {mode === 'in' ? 'Sign in' : setup ? 'Create the owner account' : 'Create account'}
        </Button>
      </form>
      {!setup && signup && (
        <p className="mt-6 text-center text-sm text-text-secondary">
          {mode === 'in' ? 'New here? ' : 'Have an account? '}
          <button type="button" className="cursor-pointer border-0 bg-transparent p-0 font-medium text-text-primary underline underline-offset-4" onClick={() => (setMode(mode === 'in' ? 'up' : 'in'), setError(''))}>
            {mode === 'in' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
      )}
    </Frame>
  )
}

/** Signed in, but the owner hasn't made this person an admin yet. */
export function NoAccessPage({ username, onSignOut }: { username: string; onSignOut: () => void }) {
  return (
    <Frame title="Waiting for access">
      <p className="mb-6 text-center text-sm text-text-secondary">
        You're signed in as <strong className="text-text-primary">{username}</strong>. Ask the owner to make you an admin, then reload this page.
      </p>
      <Button variant="secondary" className="w-full" onClick={onSignOut}>
        Sign out
      </Button>
    </Frame>
  )
}
