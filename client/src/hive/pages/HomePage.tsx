import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  ArrowRight,
  Check,
  ChevronDown,
  Cpu,
  FolderGit2,
  KeyRound,
  MessageSquare,
  Network,
  Server,
  Sparkles,
  Wallet,
} from 'lucide-react'
import { CopilotMark as Bot } from '../marks'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui'
import { cn } from '@/lib/utils'
import { AgentChip, defaultSpec } from '../AgentPicker'
import { AgentMark } from '../agents'
import { projectColor } from '../projectColor'
import { useHive } from '../store'
import type { AgentSpec } from '../types'
import { fmtCost, fmtTokens, timeAgo } from '../ui'
import { Composer, Row, RowList, SegmentedControl, StatusPill, type Intent } from '../kit'
import { setFocusProject } from '../Showcase'
import { Dot, NeedsList, useNeeds, useOverview } from '../Inbox'

const QUICK_PROMPTS: { label: string; intent: Intent; prompt: string }[] = [
  {
    label: 'Multi-agent feature build',
    intent: 'team',
    prompt: 'Plan and build a complete feature end-to-end with parallel specialist agents (frontend, backend, and tests).',
  },
  {
    label: 'Audit & fix codebase issues',
    intent: 'team',
    prompt: 'Run a multi-pass audit across the repository for bugs, UI inconsistencies, and failing tests, then fix them cleanly.',
  },
  {
    label: 'Debug a failing test or PR',
    intent: 'do',
    prompt: 'Investigate the latest failing CI check, trace the root cause, and push a verified fix.',
  },
  {
    label: 'Architecture & design brainstorm',
    intent: 'ask',
    prompt: 'Compare architectural approaches and recommend the cleanest, most maintainable implementation.',
  },
]

export default function HomePage() {
  const { boot, live, machines, approvals } = useHive()
  const navigate = useNavigate()
  const { tasks, today } = useOverview()
  const needs = useNeeds(tasks)
  const [target, setTarget] = useState<string>(() => {
    try {
      return localStorage.getItem('hive:lastProject') ?? ''
    } catch {
      return ''
    }
  })
  const [intent, setIntent] = useState<Intent>('team')
  const [strategy, setStrategy] = useState<'savings' | 'fast' | 'balanced' | 'quality'>('balanced')
  const [freeOnly, setFreeOnly] = useState(false)
  const [quick, setQuick] = useState(false)
  const [text, setText] = useState('')
  const [spec, setSpec] = useState<AgentSpec | null>(() => (boot ? defaultSpec(boot, undefined, undefined) : null))
  const busy = false

  const hour = new Date().getHours()
  const hello = hour < 5 ? 'Working late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const project = boot?.projects.find((p) => p.id === target) ?? null
  const setup = useMemo(
    () =>
      boot
        ? [
            { id: 'keys', done: boot.keys.length > 0, label: 'Add an AI key', to: '/hive/keys', icon: KeyRound },
            { id: 'github', done: boot.github.length > 0, label: 'Connect GitHub repositories', to: '/hive/projects', icon: FolderGit2 },
            { id: 'project', done: boot.projects.length > 0, label: 'Open NexoraGuru as a project', to: '/hive/projects/guide', icon: Sparkles },
            { id: 'machine', done: machines.length > 0, label: 'Connect a local machine (optional)', to: '/hive/machines', icon: Server },
          ]
        : [],
    [boot, machines.length],
  )
  if (!boot) return null
  const doneCount = setup.filter((s) => s.done).length

  const running = tasks.filter((t) => t.status === 'running' || t.status === 'queued')
  const recent = tasks.filter((t) => !['running', 'queued', 'review'].includes(t.status) && !needs.failed.includes(t)).slice(0, 8)

  const go = () => {
    const body = text.trim()
    if (!body || busy) return
    if (target) setFocusProject(target)
    if (intent === 'ask') navigate('/hive/chat', { state: { send: body, spec } })
    else if (intent === 'team') navigate('/hive/copilot?mode=team', { state: { draft: body, preference: strategy, freeOnly, projectId: target || undefined } })
    else navigate('/hive/copilot', { state: { send: body, quick, projectId: target || undefined } })
  }

  const onlineMachines = machines.filter((m) => m.online).length
  const healthyKeys = boot.keys.filter((k) => k.status === 'ok' && !k.disabled).length

  return (
    <div className="mx-auto w-full max-w-[960px] px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
      {/* Claude-inspired centered Multi-Agent Hero & Prompt Surface */}
      <section className="mx-auto max-w-[760px] text-center" aria-label="Start a conversation or multi-agent team">
        <div className="inline-flex items-center gap-2 rounded-md border border-[var(--hv-border)] bg-[var(--hv-surface-1)] px-3 py-1 text-[12px] text-[var(--hv-text-2)]">
          <span
            className={cn('size-2 rounded-full', live.length > 0 ? 'bg-[var(--hv-accent)] hv-live' : 'bg-[var(--hv-success)]')}
            aria-hidden="true"
          />
          <span className="hv-num font-medium text-[var(--hv-text-1)]">
            {live.length > 0 ? `${live.length} agent${live.length === 1 ? '' : 's'} active` : 'Multi-Agent Hive Ready'}
          </span>
          <span className="text-[var(--hv-text-3)]">·</span>
          <span className="hv-num">{healthyKeys} models</span>
          <span className="text-[var(--hv-text-3)]">·</span>
          <span className="hv-num">{onlineMachines} online</span>
          {approvals.length > 0 && (
            <>
              <span className="text-[var(--hv-text-3)]">·</span>
              <span className="font-semibold text-[var(--hv-warning)]">{approvals.length} awaiting approval</span>
            </>
          )}
        </div>

        <h1 className="mt-4 font-display text-2xl font-semibold tracking-tight text-[var(--hv-text-1)] sm:text-4xl">
          {hello}, {boot.me.username}
        </h1>
        <p className="mx-auto mt-2 max-w-[52ch] text-[14px] text-[var(--hv-text-2)]">
          Chat directly with any model, run an autonomous Copilot, or orchestrate a full multi-agent specialist team across your projects.
        </p>

        {/* Quick Mode Switcher Pills */}
        <div className="mt-5 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-lg border border-[var(--hv-border)] bg-[var(--hv-surface-1)] p-1">
          {(
            [
              { id: 'team', label: 'Multi-Agent Team', icon: Network },
              { id: 'do', label: 'Copilot Agent', icon: Bot },
              { id: 'ask', label: 'Direct Chat', icon: MessageSquare },
            ] as const
          ).map((m) => {
            const IconComp = m.icon
            const active = intent === m.id
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setIntent(m.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors',
                  active
                    ? 'bg-[var(--hv-accent)] text-[var(--hv-accent-fg)]'
                    : 'text-[var(--hv-text-2)] hover:bg-[var(--hv-surface-2)] hover:text-[var(--hv-text-1)]',
                )}
              >
                <IconComp className="size-3.5" />
                {m.label}
              </button>
            )
          })}
        </div>

        {/* Centered Claude-style Composer */}
        <div className="mt-4 text-left">
          <Composer
            value={text}
            onChange={setText}
            onSubmit={go}
            busy={busy}
            intent={intent}
            onIntent={setIntent}
            autoFocus
            label="Message Hive"
            placeholder={
              intent === 'ask'
                ? 'Ask any model anything — paste code, attach files, or compare outputs…'
                : intent === 'team'
                  ? 'Describe a goal — Hive splits the work, assigns the best model per specialist, and runs them in parallel…'
                  : 'Tell Copilot what to build, debug, or ship…'
            }
            chips={
              <>
                <Menu>
                  <MenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex h-7 max-w-[220px] items-center gap-1.5 rounded-[var(--hv-r-btn)] px-2.5 text-[12px] text-[var(--hv-text-2)] ring-1 ring-inset ring-[var(--hv-border)] hover:text-[var(--hv-text-1)] hover:ring-[var(--hv-border-strong)]"
                    >
                      {project ? <span className="hive-hex size-2.5 shrink-0" style={{ background: projectColor(project.color) }} /> : <FolderGit2 className="size-3.5" />}
                      <span className="truncate">{project ? project.name : 'Any project'}</span>
                      <ChevronDown className="size-3 text-[var(--hv-text-3)]" />
                    </button>
                  </MenuTrigger>
                  <MenuContent align="start" className="w-64">
                    <MenuItem onSelect={() => setTarget('')}>
                      <Bot className="size-3.5" /> Any project — auto-detect
                    </MenuItem>
                    {boot.projects.length > 0 && <MenuLabel>Projects</MenuLabel>}
                    {boot.projects.map((p) => (
                      <MenuItem key={p.id} onSelect={() => setTarget(p.id)}>
                        <span className="hive-hex size-3" style={{ background: projectColor(p.color) }} /> {p.name}
                      </MenuItem>
                    ))}
                    <MenuItem onSelect={() => navigate('/hive/projects')}>
                      <FolderGit2 className="size-3.5" /> Browse all GitHub repos…
                    </MenuItem>
                  </MenuContent>
                </Menu>
                {spec && intent === 'ask' && <AgentChip boot={boot} spec={spec} onChange={setSpec} need="chat" />}
              </>
            }
            options={
              intent === 'team' ? (
                <>
                  <SegmentedControl
                    size="sm"
                    label="Routing strategy"
                    value={strategy}
                    onChange={setStrategy}
                    options={[
                      { value: 'savings', label: 'Low cost' },
                      { value: 'fast', label: 'Fastest' },
                      { value: 'balanced', label: 'Balanced' },
                      { value: 'quality', label: 'Best quality' },
                    ]}
                  />
                  <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--hv-text-2)]">
                    <input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} className="size-3.5 accent-[var(--hv-accent)]" /> Free models only
                  </label>
                </>
              ) : intent === 'do' ? (
                <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--hv-text-2)]">
                  <input type="checkbox" checked={quick} onChange={(e) => setQuick(e.target.checked)} className="size-3.5 accent-[var(--hv-accent)]" /> Fast mode
                </label>
              ) : (
                <span className="text-[12px] text-[var(--hv-text-3)]">Select a specific model above or leave on Auto.</span>
              )
            }
          />
        </div>

        {/* Starter Prompt Chips */}
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {QUICK_PROMPTS.map((qp) => (
            <button
              key={qp.label}
              type="button"
              onClick={() => {
                setIntent(qp.intent)
                setText(qp.prompt)
              }}
              className="rounded-md border border-[var(--hv-border)] bg-[var(--hv-surface-1)] px-2.5 py-1 text-[12px] text-[var(--hv-text-2)] transition-colors hover:border-[var(--hv-border-strong)] hover:text-[var(--hv-text-1)]"
            >
              {qp.label}
            </button>
          ))}
        </div>
      </section>

      {/* Compact 4-Card Workspace Telemetry Strip */}
      <section className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Workspace telemetry">
        <MetricTile icon={<Activity className="size-3.5" />} label="Tokens today" value={fmtTokens(today?.tokens ?? 0)} sub={`${today?.requests ?? 0} requests`} />
        <MetricTile icon={<Wallet className="size-3.5" />} label="Spend today" value={fmtCost(today?.cost) ?? '$0'} sub="Budgets & savings" onClick={() => navigate('/hive/spend')} />
        <MetricTile icon={<Cpu className="size-3.5" />} label="Healthy keys" value={`${healthyKeys}/${boot.keys.length}`} sub="AI providers" onClick={() => navigate('/hive/keys')} />
        <MetricTile icon={<Server className="size-3.5" />} label="Machines" value={`${onlineMachines}/${machines.length}`} sub={`${boot.projects.length} projects`} onClick={() => navigate('/hive/machines')} />
      </section>

      {/* Setup Checklist (only shown until workspace setup is complete) */}
      {doneCount < setup.length && (
        <section className="mt-6 rounded-xl border border-[var(--hv-border)] bg-[var(--hv-surface-1)] p-4" aria-label="Workspace setup">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="m-0 font-display text-[14px] font-semibold text-[var(--hv-text-1)]">Complete Workspace Setup</h2>
            <span className="hv-num text-[12px] text-[var(--hv-text-3)]">
              {doneCount} / {setup.length} ready
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {setup.map((st) => {
              const IconComp = st.icon
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => navigate(st.to)}
                  className="flex items-center gap-3 rounded-lg border border-[var(--hv-border)] bg-[var(--hv-bg-app)] px-3 py-2.5 text-left transition-colors hover:border-[var(--hv-border-strong)]"
                >
                  <span className={cn('grid size-7 shrink-0 place-items-center rounded-md', st.done ? 'bg-[color-mix(in_oklab,var(--hv-success)_14%,transparent)] text-[var(--hv-success)]' : 'bg-[var(--hv-surface-2)] text-[var(--hv-text-2)]')}>
                    {st.done ? <Check className="size-3.5" /> : <IconComp className="size-3.5" />}
                  </span>
                  <span className={cn('min-w-0 flex-1 truncate text-[13px]', st.done ? 'text-[var(--hv-text-3)] line-through' : 'font-medium text-[var(--hv-text-1)]')}>
                    {st.label}
                  </span>
                  <ArrowRight className="size-3.5 shrink-0 text-[var(--hv-text-3)]" />
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* Needs Attention */}
      {needs.count > 0 && (
        <section className="mt-6" aria-label="Needs attention">
          <SectionHead title="Needs Attention" count={needs.count} />
          <NeedsList needs={needs} />
        </section>
      )}

      {/* Live Multi-Agent Swarm Strip */}
      {live.length > 0 && (
        <section className="mt-6" aria-label="Active agents">
          <SectionHead title="Active Multi-Agent Team" count={live.length} action={<LinkBtn onClick={() => navigate('/hive/machines')}>Inspect machines</LinkBtn>} />
          <div className="grid gap-2.5 sm:grid-cols-2">
            {live.slice(0, 6).map((a) => {
              const p = boot.projects.find((x) => x.id === a.projectId)
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => navigate(`/hive/p/${a.projectId}/t/${a.taskId}`)}
                  className="flex items-start gap-3 rounded-xl border border-[var(--hv-border)] bg-[var(--hv-surface-1)] p-3.5 text-left transition-colors hover:border-[var(--hv-border-strong)]"
                >
                  <AgentMark provider={a.provider} model={a.model} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-semibold text-[var(--hv-text-1)]">{a.name}</span>
                      <span className="hive-dot-run size-1.5 shrink-0 rounded-full bg-[var(--hv-accent)]" aria-hidden="true" />
                    </span>
                    <span className="hv-mono block truncate text-[11px] text-[var(--hv-text-3)]">{a.model}</span>
                    <span className="mt-1 block truncate text-[12px] text-[var(--hv-text-2)]">{a.doing || a.taskTitle}</span>
                    {p && <span className="mt-0.5 block truncate text-[11px] text-[var(--hv-text-3)]">{p.name}</span>}
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* Active & Recent Sessions */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[var(--hv-border)] bg-[var(--hv-surface-1)] p-4" aria-label="Running sessions">
          <SectionHead title="Running Sessions" count={running.length || undefined} />
          {running.length ? (
            <RowList label="Running">
              {running.map((t) => (
                <Row
                  key={t.id}
                  leading={<Dot color={t.project_color} />}
                  title={t.title}
                  meta={`${t.project_name} · ${(t.agents ?? []).map((a) => a.name).join(', ') || 'starting'}`}
                  trailing={
                    <>
                      <StatusPill size="sm" status={t.status} />
                      <span className="hv-num w-10 text-right text-[var(--hv-text-3)]">{timeAgo(t.updated_at)}</span>
                    </>
                  }
                  onOpen={() => navigate(`/hive/p/${t.project_id}/t/${t.id}`)}
                />
              ))}
            </RowList>
          ) : (
            <p className="m-0 py-4 text-[13px] text-[var(--hv-text-3)]">No sessions running right now. Launch a team or Copilot task above.</p>
          )}
        </section>

        <section className="rounded-xl border border-[var(--hv-border)] bg-[var(--hv-surface-1)] p-4" aria-label="Recent sessions">
          <SectionHead title="Recent Sessions" action={<LinkBtn onClick={() => navigate('/hive/projects')}>All projects</LinkBtn>} />
          {recent.length ? (
            <RowList label="Recent work">
              {recent.slice(0, 5).map((t) => (
                <Row
                  key={t.id}
                  leading={<Dot color={t.project_color} />}
                  title={t.title}
                  meta={t.project_name}
                  trailing={
                    <>
                      <StatusPill size="sm" status={t.status} />
                      <span className="hv-num w-10 text-right text-[var(--hv-text-3)]">{timeAgo(t.updated_at)}</span>
                    </>
                  }
                  onOpen={() => navigate(`/hive/p/${t.project_id}/t/${t.id}`)}
                />
              ))}
            </RowList>
          ) : (
            <p className="m-0 py-4 text-[13px] text-[var(--hv-text-3)]">Completed agent sessions will appear here.</p>
          )}
        </section>
      </div>
    </div>
  )
}

function MetricTile({ icon, label, value, sub, onClick }: { icon: React.ReactNode; label: string; value: string; sub: string; onClick?: () => void }) {
  const inner = (
    <>
      <div className="flex items-center justify-between text-[var(--hv-text-3)]">
        <span className="font-mono text-[10.5px] font-semibold tracking-wider uppercase">{label}</span>
        {icon}
      </div>
      <div className="hv-num mt-2 font-display text-xl font-semibold tracking-tight text-[var(--hv-text-1)]">{value}</div>
      <div className="mt-0.5 text-[11.5px] text-[var(--hv-text-3)]">{sub}</div>
    </>
  )
  const cls = 'rounded-xl border border-[var(--hv-border)] bg-[var(--hv-surface-1)] p-3.5 text-left transition-colors'
  return onClick ? (
    <button type="button" onClick={onClick} className={cn(cls, 'cursor-pointer hover:border-[var(--hv-border-strong)]')}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  )
}

function SectionHead({ title, count, action }: { title: string; count?: number; action?: React.ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center gap-2">
      <h2 className="m-0 font-display text-[14px] font-semibold tracking-tight text-[var(--hv-text-1)]">{title}</h2>
      {count != null && <span className="hv-num rounded bg-[var(--hv-surface-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--hv-text-2)]">{count}</span>}
      <span className="ml-auto">{action}</span>
    </div>
  )
}

function LinkBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--hv-text-2)] hover:text-[var(--hv-text-1)]">
      {children} <ArrowRight className="size-3" />
    </button>
  )
}
