import { useEffect, useState } from 'react';
import { del, get, message, patch, post } from '../api';
import { Icon } from '../ui/icons';
import { Dialog, HexLoad, Switch, useToast, When } from '../ui/kit';

type Mem = { on: boolean; items: { id: string; text: string; at: number }[] };

/** Settings → Memory: what Scout remembers about you between chats. */
export function Memory() {
  const toast = useToast();
  const [m, setM] = useState<Mem | null>(null);
  const [text, setText] = useState('');
  const [clear, setClear] = useState(false);
  useEffect(() => { get<Mem>('/api/memory').then(setM, (e) => toast({ kind: 'fail', title: message(e) })); }, [toast]);
  if (!m) return <HexLoad label="Loading your memory" rows={3} />;
  const add = async () => { if (text.trim().length < 2) return; setM(await post<Mem>('/api/memory', { text: text.trim() })); setText(''); };
  return (
    <div className="stack16">
      <section className="card pad">
        <div className="row-between">
          <div><h2 className="card-t">Let Scout remember things about you</h2><p className="faint">Your name, your work, how you like answers. Scout uses them in every chat and tells you when it learns something new.</p></div>
          <Switch on={m.on} label="Memory" onChange={async (on) => setM(await patch<Mem>('/api/memory', { on }))} />
        </div>
      </section>
      <section className="card pad">
        <h2 className="card-t">What Scout remembers <span className="faint">({m.items.length})</span></h2>
        {m.items.length === 0 ? <p className="faint">Nothing yet. Tell Scout something about yourself in a chat, or add it here.</p> : (
          <ul className="mem-list">
            {m.items.slice().reverse().map((i) => (
              <li key={i.id}><span>{i.text}</span><small className="faint"><When ms={i.at} /></small>
                <button className="btn quiet icon-only" aria-label={`Forget: ${i.text}`} onClick={async () => setM(await del<Mem>(`/api/memory/${i.id}`))}><Icon name="trash" size={14} /></button></li>
            ))}
          </ul>
        )}
        <form className="mem-add" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <label className="sr-only" htmlFor="mem-new">Add something to remember</label>
          <input id="mem-new" className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Prefers short answers with examples…" />
          <button className="btn ghost" disabled={text.trim().length < 2}><Icon name="plus" />Add</button>
        </form>
        {m.items.length > 0 && <button className="btn quiet danger sm mem-clear" onClick={() => setClear(true)}>Forget everything</button>}
      </section>
      <Dialog open={clear} title="Forget everything?" onClose={() => setClear(false)} footer={<><button className="btn ghost" onClick={() => setClear(false)}>Keep it</button><button className="btn primary danger" onClick={async () => { setM(await del<Mem>('/api/memory/all')); setClear(false); }}>Forget everything</button></>}>
        <p>Scout will forget all {m.items.length} things it remembers about you. Your chats stay.</p>
      </Dialog>
    </div>
  );
}
