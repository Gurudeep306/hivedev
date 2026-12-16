import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { get } from '../api';
import { Icon } from '../ui/icons';
import type { Tool } from './artifacts';
import type { ChatRow } from './ChatList';

/** What a starter puts in the box. Nothing is sent: you read it, finish it and press Enter. */
export type Start = { label: string; text: string; tool?: Tool; web?: boolean };

const IDEAS: Start[] = [
  { label: 'Explain something simply', text: 'Explain this simply, as if I’m new to it: ' },
  { label: 'Plan a trip', text: 'Plan a relaxed 3-day trip to ' },
  { label: 'Write an email', text: 'Write a short, polite email that ' },
  { label: 'Fix my code', text: 'Find the bug in this code and explain the fix:\n\n' },
  { label: 'Summarise my notes', text: 'Turn these notes into a one-page summary:\n\n' },
  { label: 'Make slides', text: '', tool: 'slides' },
  { label: 'Quiz me', text: '', tool: 'quiz' },
  { label: 'Make a chart', text: '', tool: 'chart' },
  { label: 'What’s new this week', text: 'What happened this week in ', web: true },
];
/** Three ideas, a different three each visit. */
const three = () => [...IDEAS].sort(() => Math.random() - 0.5).slice(0, 3);

/** One quiet row under the new-chat box: three ideas and, if you have one, the chat to pick up again. */
export function Starters({ onPick, hidden }: { onPick: (s: Start) => void; hidden: boolean }) {
  const [ideas] = useState(three);
  const [last, setLast] = useState<ChatRow | null>(null);
  // Pinned first, then the most recent.
  useEffect(() => { get<{ chats: ChatRow[] }>('/api/chats').then((r) => setLast([...r.chats].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)[0] ?? null), () => undefined); }, []);
  return (
    <div className={`ce-starters${hidden ? ' gone' : ''}`} aria-hidden={hidden || undefined}>
      {ideas.map((s) => <button key={s.label} type="button" className="ce-idea" tabIndex={hidden ? -1 : undefined} onClick={() => onPick(s)}>{s.label}</button>)}
      {last && (
        <Link to={`/c/${last.id}`} className="ce-idea ce-last" tabIndex={hidden ? -1 : undefined} title={`Continue “${last.title}”`}>
          <Icon name={last.pinned ? 'pin' : 'clock'} size={13} /><span>{last.title}</span>
        </Link>
      )}
    </div>
  );
}
