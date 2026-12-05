import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, ChevronsUpDown, FolderGit2, Plus } from 'lucide-react'
import { CopilotMark as Bot } from '../marks'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/sc/command'
import { AgentChip, defaultSpec } from '../AgentPicker'
import { useHive } from '../store'
import type { AgentSpec, Project } from '../types'
import { BlurFade } from '@/components/sc/blur-fade'
import { Composer, SegmentedControl, type Intent } from '../kit'
import { ProjectAvatar, setFocusProject } from '../Showcase'

export default function HomePage() {
  const { boot } = useHive()
  const navigate = useNavigate()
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
  if (!boot) return null

  const go = () => {
    const body = text.trim()
    if (!body || busy) return
    if (target) setFocusProject(target)
    if (intent === 'ask') navigate('/hive/chat', { state: { send: body, spec } })
    else if (intent === 'team') navigate('/hive/copilot?mode=team', { state: { draft: body, preference: strategy, freeOnly, projectId: target || undefined } })
    else navigate('/hive/copilot', { state: { send: body, quick, projectId: target || undefined } })
  }

  return (
    <div className="mx-auto flex min-h-full w-full max-w-[808px] flex-col justify-center px-4 pb-[18vh] pt-8 sm:px-6">
      <section className="text-center" aria-label="Start a conversation or multi-agent team">
        <BlurFade delay={0.05}>
        <h1 className="m-0 font-display text-2xl font-semibold tracking-tight text-[var(--hv-text-1)] sm:text-4xl">
          {hello}, {boot.me.username}
        </h1>
        </BlurFade>

        <div className="mt-6 text-left">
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
                <ProjectChip projects={boot.projects} value={target} onChange={setTarget} onBrowse={() => navigate('/hive/projects')} />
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

      </section>

    </div>
  )
}

/* The composer's project chip: the same searchable command menu as the
   top bar's project switcher (shadcn team switcher on cmdk). */
function ProjectChip({ projects, value, onChange, onBrowse }: { projects: Project[]; value: string; onChange: (id: string) => void; onBrowse: () => void }) {
  const [open, setOpen] = useState(false)
  const project = projects.find((p) => p.id === value) ?? null
  const pick = (id: string) => {
    onChange(id)
    setOpen(false)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex h-7 max-w-[220px] items-center gap-1.5 rounded-[var(--hv-r-btn)] px-2 text-[12px] text-[var(--hv-text-2)] hover:bg-[var(--hv-surface-2)] hover:text-[var(--hv-text-1)] data-[state=open]:bg-[var(--hv-surface-2)]"
        >
          {project ? <ProjectAvatar project={project} size={16} /> : <FolderGit2 className="size-3.5" />}
          <span className="truncate">{project ? project.name : 'Any project'}</span>
          <ChevronsUpDown className="size-3 text-[var(--hv-text-3)]" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[300px] p-0">
        <Command>
          <CommandInput placeholder="Find a project" />
          <CommandList className="hive-scroll max-h-[320px]">
            <CommandEmpty>No projects match.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="any project auto" onSelect={() => pick('')} className="gap-2.5">
                <span className="grid size-[22px] place-items-center rounded-md bg-ui-muted">
                  <Bot className="size-3.5" />
                </span>
                <span className="flex-1">Any project, chosen for you</span>
                {!project && <Check className="size-3.5 text-ui-primary" aria-label="Selected" />}
              </CommandItem>
            </CommandGroup>
            {projects.length > 0 && (
              <CommandGroup heading="Projects">
                {projects.map((p) => (
                  <CommandItem key={p.id} value={`${p.name} ${p.repo_owner ?? ''}/${p.repo_name ?? ''} ${p.id}`} onSelect={() => pick(p.id)} className="gap-2.5">
                    <ProjectAvatar project={p} size={22} />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    {project?.id === p.id && <Check className="size-3.5 text-ui-primary" aria-label="Selected" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandSeparator />
            <CommandGroup>
              <CommandItem
                value="browse github repositories"
                onSelect={() => {
                  setOpen(false)
                  onBrowse()
                }}
                className="gap-2.5"
              >
                <span className="grid size-[22px] place-items-center rounded-md border border-dashed border-ui-border">
                  <Plus className="size-3.5" />
                </span>
                Add a repository
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
