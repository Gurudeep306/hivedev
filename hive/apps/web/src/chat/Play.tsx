import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../ui/icons';
import '../styles/play.css';

type Q = { q: string; choices: string[]; answer: number; why?: string };
type Card = { front: string; back: string };

/** Reads a quiz the AI wrote. Questions without a valid answer are left out rather than guessed. */
export function quizOf(body: string): { title: string; questions: Q[] } | null {
  try {
    const j = JSON.parse(body) as { title?: unknown; questions?: unknown[] };
    const questions = (Array.isArray(j.questions) ? j.questions : []).map((x) => x as Record<string, unknown>)
      .map((x) => ({ q: String(x.q ?? x.question ?? '').trim(), choices: (Array.isArray(x.choices) ? x.choices : x.options as unknown[] ?? []).map((c) => String(c).trim()).filter(Boolean).slice(0, 6), answer: Number(x.answer), why: x.why ? String(x.why) : undefined }))
      .filter((x) => x.q && x.choices.length >= 2 && Number.isInteger(x.answer) && x.answer >= 0 && x.answer < x.choices.length);
    return questions.length ? { title: String(j.title ?? 'Quiz'), questions } : null;
  } catch { return null; }
}
export function cardsOf(body: string): { title: string; cards: Card[] } | null {
  try {
    const j = JSON.parse(body) as { title?: unknown; cards?: unknown[] };
    const cards = (Array.isArray(j.cards) ? j.cards : []).map((x) => x as Record<string, unknown>)
      .map((x) => ({ front: String(x.front ?? x.q ?? '').trim(), back: String(x.back ?? x.a ?? '').trim() })).filter((x) => x.front && x.back);
    return cards.length ? { title: String(j.title ?? 'Flashcards'), cards } : null;
  } catch { return null; }
}

const LETTERS = 'ABCDEF';
const kept = <T,>(key: string, fallback: T): T => { try { const v = localStorage.getItem(`hive.play.${key}`); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } };
const keep = (key: string, v: unknown) => { try { localStorage.setItem(`hive.play.${key}`, JSON.stringify(v)); } catch { /* full */ } };

/** A quiz in the chat: one question at a time, checked at once, with the reason; a score and your mistakes at the end. */
export function Quiz({ body, done, id, onAsk }: { body: string; done: boolean; id: string; onAsk?: (text: string) => void }) {
  const quiz = useMemo(() => (done ? quizOf(body) : null), [body, done]);
  const [picks, setPicks] = useState<(number | null)[]>(() => kept(id, []));
  const [at, setAt] = useState(() => Math.min(kept<(number | null)[]>(id, []).filter((x) => x != null).length, 99));
  useEffect(() => { keep(id, picks); }, [id, picks]);
  const n = quiz?.questions.length ?? 0;
  const q = quiz?.questions[at];
  const picked = picks[at] ?? null;
  const choose = (i: number) => { if (picked != null) return; setPicks((p) => { const x = [...p]; x[at] = i; return x; }); };
  useEffect(() => {
    if (!q) return;
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea, [contenteditable]')) return;
      const i = Number(e.key) - 1;
      if (i >= 0 && i < q.choices.length && document.activeElement?.closest(`[data-quiz="${id}"]`)) choose(i);
    };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  });
  if (!done) return <div className="play busy"><Icon name="check" size={16} /><span>Writing a quiz… {(body.match(/"q"\s*:/g) ?? []).length} questions so far</span></div>;
  if (!quiz) return <div className="play busy"><Icon name="info" size={16} /><span>This quiz couldn’t be read. Ask again for a quiz.</span></div>;
  const right = quiz.questions.filter((x, i) => picks[i] === x.answer).length;
  const answered = picks.filter((x) => x != null).length;
  if (at >= n) {
    const pct = Math.round((right / n) * 100);
    const missed = quiz.questions.map((x, i) => ({ x, i })).filter(({ x, i }) => picks[i] !== x.answer);
    return (
      <section className="play quiz end" data-quiz={id} aria-label={`${quiz.title}: results`}>
        <div className="qz-score">
          <svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5" className="track" /><circle cx="18" cy="18" r="15.5" className="fill" style={{ strokeDasharray: `${(pct / 100) * 97.4} 97.4` }} /></svg>
          <div><b>{right} / {n}</b><span>{pct >= 90 ? 'Excellent.' : pct >= 70 ? 'Solid work.' : pct >= 50 ? 'Getting there.' : 'Worth another pass.'} {pct}% right</span></div>
        </div>
        {missed.length > 0 && (
          <ol className="qz-missed" aria-label="What you missed">
            {missed.map(({ x, i }) => (
              <li key={i}><b>{x.q}</b><span>Your answer: {picks[i] != null ? x.choices[picks[i]!] : '—'}</span><span className="ok">Right answer: {x.choices[x.answer]}</span></li>
            ))}
          </ol>
        )}
        <div className="qz-acts">
          {missed.length > 0 && onAsk && <button type="button" className="btn primary sm" onClick={() => onAsk(`I took the quiz "${quiz.title}" and got ${right} of ${n}. Explain my mistakes simply, one by one, and why the right answers are right:\n${missed.map(({ x, i }) => `- ${x.q} I answered "${picks[i] != null ? x.choices[picks[i]!] : 'nothing'}"; the right answer is "${x.choices[x.answer]}".`).join('\n')}`)}><Icon name="brain" size={14} />Explain my mistakes</button>}
          {missed.length > 0 && onAsk && <button type="button" className="btn ghost sm" onClick={() => onAsk(`Make flashcards of just what I got wrong in the quiz "${quiz.title}": ${missed.map(({ x }) => `${x.q} → ${x.choices[x.answer]}`).join('; ')}`)}><Icon name="cards" size={14} />Flashcards of my mistakes</button>}
          <button type="button" className="btn ghost sm" onClick={() => { setPicks([]); setAt(0); }}><Icon name="refresh" size={14} />Try again</button>
        </div>
      </section>
    );
  }
  return (
    <section className="play quiz" data-quiz={id} aria-label={quiz.title}>
      <header className="qz-head">
        <span className="qz-title"><Icon name="check" size={14} />{quiz.title}</span>
        <span className="qz-count">Question {at + 1} of {n}</span>
      </header>
      <div className="qz-bar" aria-hidden="true">{quiz.questions.map((x, i) => <i key={i} className={picks[i] == null ? (i === at ? 'now' : '') : picks[i] === x.answer ? 'ok' : 'no'} />)}</div>
      <p className="qz-q">{q!.q}</p>
      <div className="qz-choices" role="radiogroup" aria-label="Choices">
        {q!.choices.map((c, i) => {
          const state = picked == null ? '' : i === q!.answer ? ' ok' : i === picked ? ' no' : ' dim';
          return (
            <button key={i} type="button" role="radio" aria-checked={picked === i} disabled={picked != null && i !== picked && i !== q!.answer} className={`qz-c${state}`} onClick={() => choose(i)}>
              <span className="qz-l">{picked != null && i === q!.answer ? <Icon name="check" size={13} /> : picked === i ? <Icon name="x" size={13} /> : LETTERS[i]}</span>
              <span>{c}</span>
            </button>
          );
        })}
      </div>
      {picked != null && (
        <div className={`qz-why ${picked === q!.answer ? 'ok' : 'no'}`} role="status">
          <b>{picked === q!.answer ? 'Right.' : `Not quite: it’s ${LETTERS[q!.answer]}.`}</b>{q!.why ? ` ${q!.why}` : ''}
        </div>
      )}
      <footer className="qz-foot">
        <span className="faint">{answered ? `${right} of ${answered} right so far` : 'Pick an answer, or press 1–' + q!.choices.length}</span>
        <span className="grow" />
        {at > 0 && <button type="button" className="btn quiet sm" onClick={() => setAt(at - 1)}><Icon name="left" size={14} />Back</button>}
        <button type="button" className="btn primary sm" disabled={picked == null} onClick={() => setAt(at + 1)}>{at + 1 === n ? 'See my score' : 'Next'}<Icon name="right" size={14} /></button>
      </footer>
    </section>
  );
}

/** A deck of flashcards: flip, then say whether you knew it; the ones you didn't come back until you do. */
export function Cards({ body, done, id, onAsk }: { body: string; done: boolean; id: string; onAsk?: (text: string) => void }) {
  const deck = useMemo(() => (done ? cardsOf(body) : null), [body, done]);
  const [queue, setQueue] = useState<number[]>([]);
  const [known, setKnown] = useState<number[]>([]);
  const [again, setAgain] = useState<number[]>([]);
  const [flip, setFlip] = useState(false);
  useEffect(() => { if (deck) setQueue(deck.cards.map((_, i) => i)); }, [deck]);
  if (!done) return <div className="play busy"><Icon name="cards" size={16} /><span>Writing flashcards… {(body.match(/"front"\s*:/g) ?? []).length} so far</span></div>;
  if (!deck) return <div className="play busy"><Icon name="info" size={16} /><span>These flashcards couldn’t be read. Ask again for flashcards.</span></div>;
  const cur = queue[0];
  const answer = (ok: boolean) => {
    if (cur == null) return;
    setFlip(false);
    if (ok) { setKnown((k) => (k.includes(cur) ? k : [...k, cur])); setQueue((q) => q.slice(1)); }
    else { setAgain((a) => (a.includes(cur) ? a : [...a, cur])); setQueue((q) => [...q.slice(1), cur]); }
  };
  const shuffle = () => { setFlip(false); setQueue((q) => [...q].sort(() => Math.random() - 0.5)); };
  const restart = (only?: number[]) => { setFlip(false); setKnown([]); setAgain([]); setQueue(only ?? deck.cards.map((_, i) => i)); };
  const csv = () => {
    const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const url = URL.createObjectURL(new Blob([deck.cards.map((c) => `${esc(c.front)},${esc(c.back)}`).join('\n')], { type: 'text/csv' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${deck.title.replace(/[^\w -]+/g, '').trim() || 'flashcards'}.csv` });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const total = deck.cards.length;
  return (
    <section className="play cards" aria-label={deck.title}>
      <header className="qz-head">
        <span className="qz-title"><Icon name="cards" size={14} />{deck.title}</span>
        <span className="qz-count">{known.length} of {total} known</span>
      </header>
      <div className="qz-bar" aria-hidden="true">{deck.cards.map((_, i) => <i key={i} className={known.includes(i) ? 'ok' : i === cur ? 'now' : again.includes(i) ? 'no' : ''} />)}</div>
      {cur != null ? (
        <>
          <button type="button" className={`fc${flip ? ' flipped' : ''}`} onClick={() => setFlip((f) => !f)} aria-label={flip ? `Answer: ${deck.cards[cur]!.back}. Click to see the question.` : `${deck.cards[cur]!.front}. Click to see the answer.`}>
            <span className="fc-in">
              <span className="fc-face front"><small>Question</small><b>{deck.cards[cur]!.front}</b><em>Tap to flip</em></span>
              <span className="fc-face back"><small>Answer</small><b>{deck.cards[cur]!.back}</b></span>
            </span>
          </button>
          <footer className="qz-foot">
            <button type="button" className="btn quiet sm" onClick={shuffle}><Icon name="refresh" size={14} />Shuffle</button>
            <span className="faint">{queue.length} left</span>
            <span className="grow" />
            <button type="button" className="btn ghost sm" disabled={!flip} onClick={() => answer(false)}>Again</button>
            <button type="button" className="btn primary sm" disabled={!flip} onClick={() => answer(true)}><Icon name="check" size={14} />Got it</button>
          </footer>
        </>
      ) : (
        <div className="fc-end">
          <b>{again.length ? `You knew ${total - again.length} of ${total} the first time.` : `You knew all ${total}.`}</b>
          <div className="qz-acts">
            {again.length > 0 && <button type="button" className="btn primary sm" onClick={() => restart(again)}><Icon name="refresh" size={14} />Study the {again.length} I missed</button>}
            <button type="button" className="btn ghost sm" onClick={() => restart()}>Start over</button>
            {onAsk && <button type="button" className="btn ghost sm" onClick={() => onAsk(`Quiz me on these flashcards: "${deck.title}".`)}><Icon name="check" size={14} />Quiz me on these</button>}
            <button type="button" className="btn quiet sm" onClick={csv}><Icon name="download" size={14} />Download for Anki (CSV)</button>
          </div>
        </div>
      )}
    </section>
  );
}

export default function Play({ kind, ...p }: { kind: 'quiz' | 'cards'; body: string; done: boolean; id: string; onAsk?: (text: string) => void }) {
  return kind === 'quiz' ? <Quiz {...p} /> : <Cards {...p} />;
}
