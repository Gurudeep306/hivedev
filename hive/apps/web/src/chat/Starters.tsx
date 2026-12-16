import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { get, post } from '../api';
import { Icon } from '../ui/icons';
import { When } from '../ui/kit';
import type { Tool } from './artifacts';
import type { ChatRow } from './ChatList';

/** What a starter puts in the box. Nothing is sent: you read it, finish it and press Enter. */
export type Start = { text: string; tool?: Tool; web?: boolean };
type Group = { id: string; icon: string; label: string; list: (Start & { label?: string })[] };

const GROUPS: Group[] = [
  { id: 'write', icon: 'edit', label: 'Write', list: [
    { text: 'Write a polite email saying no to a meeting, and offer another time.' },
    { text: 'Rewrite this so it’s clearer and shorter:\n\n' },
    { text: 'Turn my rough notes into a one-page summary:\n\n' },
    { text: 'Write a short, friendly bio for my profile. About me: ' },
  ] },
  { id: 'learn', icon: 'study', label: 'Learn', list: [
    { text: 'Explain how vaccines train the immune system, as if I’m new to biology.' },
    { text: 'Teach me the basics of SQL, one small step at a time.' },
    { text: 'What’s the difference between weather and climate? Give me two examples.' },
    { text: 'Quiz me on ', tool: 'quiz', label: 'Quiz me on a topic you pick' },
  ] },
  { id: 'code', icon: 'build', label: 'Code', list: [
    { text: 'Find the bug in this code and explain the fix:\n\n' },
    { text: 'Explain what this error means and how to fix it:\n\n' },
    { text: 'Write a regular expression that matches Indian phone numbers, with tests.' },
    { text: 'Review this function for speed and readability:\n\n' },
  ] },
  { id: 'plan', icon: 'canvas', label: 'Plan', list: [
    { text: 'Plan a relaxed 3-day trip to Jaipur, with food stops each day.' },
    { text: 'Make me a weekly study timetable around a 9 to 5 job.' },
    { text: 'Break this project into steps with rough times: ' },
    { text: 'Map out ', tool: 'canvas', label: 'Map out an idea as a mind map' },
  ] },
  { id: 'make', icon: 'slides', label: 'Make', list: [
    { text: 'Make slides about ', tool: 'slides', label: 'Slides about a topic you pick' },
    { text: 'Make a chart of ', tool: 'chart', label: 'A chart from numbers you paste' },
    { text: 'Make a picture of ', tool: 'image', label: 'A picture from a description' },
    { text: 'Build a web page for ', tool: 'html', label: 'A small web page' },
  ] },
  { id: 'news', icon: 'globe', label: 'Look up', list: [
    { text: 'What happened in tech news this week? Keep it to five points.', web: true },
    { text: 'Compare the best budget phones you can buy right now.', web: true },
    { text: 'Find the latest guidance on ', web: true, label: 'The latest guidance on a topic you pick' },
    { text: 'What are people saying about ', web: true, label: 'What people are saying about something' },
  ] },
];

type Shared = { id: string; title: string; text: string; uses: number };

/** Starter prompts under the new-chat box: a row of topics; picking one shows four ready-made questions. */
export function Starters({ onPick, hidden }: { onPick: (s: Start) => void; hidden: boolean }) {
  const [on, setOn] = useState<string | null>(null);
  const [shared, setShared] = useState<Shared[]>([]);
  const listId = useId();
  // Prompts people shared in this Hive's Library get their own topic, most used first.
  useEffect(() => { get<{ prompts: Shared[] }>('/api/prompts').then((r) => setShared(r.prompts.slice(0, 4)), () => undefined); }, []);
  useEffect(() => { if (hidden) setOn(null); }, [hidden]);
  const groups: Group[] = shared.length ? [{ id: 'shared', icon: 'library', label: 'Shared', list: shared.map((p) => ({ text: p.text, label: p.title })) }, ...GROUPS] : GROUPS;
  const g = groups.find((x) => x.id === on);
  const use = async (s: Start, i: number) => {
    setOn(null);
    // A shared prompt counts a use, like “Use” on the Library page.
    if (g?.id === 'shared' && shared[i]) { try { const r = await post<{ text: string }>(`/api/prompts/${shared[i]!.id}/use`); onPick({ text: r.text }); return; } catch { /* still fill the box */ } }
    onPick(s);
  };
  return (
    <div className="ce-starters">
      <div className="ce-topics" role="group" aria-label="Ideas to start with">
        {groups.map((x) => (
          <button key={x.id} type="button" className={`ce-topic${on === x.id ? ' on' : ''}`} aria-expanded={on === x.id} aria-controls={on === x.id ? listId : undefined} onClick={() => setOn(on === x.id ? null : x.id)}>
            <Icon name={x.icon} size={14} />{x.label}
          </button>
        ))}
      </div>
      {g && (
        <div className="ce-ideas" id={listId} key={g.id}>
          <div className="ce-ideas-h">
            <span>{g.id === 'shared' ? 'Shared in your Hive' : `${g.label} ideas`}</span>
            {g.id === 'shared' ? <Link to="/library?view=prompts">All prompts</Link> : <small>Fills the box. Nothing is sent yet.</small>}
          </div>
          <ul>
            {g.list.map((s, i) => (
              <li key={i} style={{ ['--i' as string]: i }}>
                <button type="button" onClick={() => void use(s, i)}>
                  <span className="ci-t">{s.label ?? s.text.trim()}</span>
                  {s.tool && <span className="ci-tag">{s.tool === 'canvas' ? 'Mind map' : s.tool === 'image' ? 'Picture' : s.tool === 'html' ? 'Web page' : s.tool[0]!.toUpperCase() + s.tool.slice(1)}</span>}
                  {s.web && <span className="ci-tag">Web</span>}
                  <Icon name="arrow" size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Pinned chats first, then the most recent: three to pick up where you left off. */
export function Recent() {
  const [rows, setRows] = useState<ChatRow[] | null>(null);
  useEffect(() => {
    const load = () => get<{ chats: ChatRow[] }>('/api/chats').then((r) => setRows(r.chats), () => setRows([]));
    void load(); addEventListener('hive:chats', load); return () => removeEventListener('hive:chats', load);
  }, []);
  if (rows === null) return <div className="ce-recent" aria-hidden="true"><div className="ce-recent-h"><span>Pick up where you left off</span></div><div className="ce-cards skel">{[0, 1, 2].map((i) => <span key={i} className="ce-card" />)}</div></div>;
  const pick = [...rows.filter((r) => r.pinned).sort((a, b) => b.updatedAt - a.updatedAt), ...rows.filter((r) => !r.pinned).sort((a, b) => b.updatedAt - a.updatedAt)].slice(0, 3);
  if (!pick.length) return null;
  return (
    <section className="ce-recent" aria-labelledby="ce-recent-h">
      <div className="ce-recent-h"><h2 id="ce-recent-h">Pick up where you left off</h2>{rows.length > 3 && <small>{rows.length} chats in the side bar</small>}</div>
      <ul className="ce-cards">
        {pick.map((r, i) => (
          <li key={r.id} className="ce-card" style={{ ['--i' as string]: i }}>
            <span className="cc-top">
              <span className={`cc-ico${r.pinned ? ' pin' : ''}`} aria-hidden="true"><Icon name={r.pinned ? 'pin' : 'chat'} size={14} /></span>
              <span className="cc-where">{r.pinned ? 'Pinned' : r.folder ?? 'Recent'}</span>
            </span>
            <Link to={`/c/${r.id}`} className="cc-title" title={r.title}>{r.title}</Link>
            <span className="cc-when"><When ms={r.updatedAt} /></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
