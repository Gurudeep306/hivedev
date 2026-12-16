import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { get } from '../api';
import { dropRecipe, STATE_LABEL, type TeamUp } from '../chat/TeamPanel';
import { RestingBee } from '../ui/Bees';
import { Icon } from '../ui/icons';
import { HexLoad, When, useToast } from '../ui/kit';
import { Logo } from '../ui/Logo';
import '../styles/teamup.css';

type Item = Pick<TeamUp, 'id' | 'chatId' | 'ask' | 'how' | 'state' | 'note' | 'createdAt' | 'finishedAt' | 'merge'> & { parts: number; models: number };
type Board = { model: string; source: string; votes: number; wins: number; yours: number; rate: number }[];
type Recipe = { id: string; name: string; parts: string[]; at: number };

/** Team ups: what your teams made, which models win your votes, and the splits you saved. */
export function TeamUps() {
  const toast = useToast();
  const [items, setItems] = useState<Item[] | null>(null);
  const [board, setBoard] = useState<Board>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  useEffect(() => {
    void get<{ items: Item[] }>('/api/teamups').then((r) => setItems(r.items), () => setItems([]));
    void get<{ models: Board }>('/api/teamups/board').then((r) => setBoard(r.models), () => undefined);
    void get<{ recipes: Recipe[] }>('/api/teamups/recipes').then((r) => setRecipes(r.recipes), () => undefined);
  }, []);
  const remove = async (r: Recipe) => {
    try { await dropRecipe(r.id); setRecipes((x) => x.filter((y) => y.id !== r.id)); toast({ kind: 'done', title: 'Recipe deleted' }); } catch (e) { toast({ kind: 'fail', title: (e as Error).message }); }
  };
  const done = items?.filter((t) => t.state === 'done').length ?? 0;
  const top = board[0];

  return (
    <div className="tu-page">
      <div className="page-h">
        <div><h1>Team ups</h1><p className="lede">Several AIs write each part of a big job, a judge picks the best, and one answer comes back. Start one with Team up in the chat box.</p></div>
        <Link className="btn primary sm" to="/"><Icon name="hex" size={14} />New Team up</Link>
      </div>
      {!items ? <HexLoad label="Loading your Team ups…" /> : items.length === 0 ? (
        <section className="card pad empty-ring"><RestingBee size={88} /><b>No Team ups yet</b><p className="faint">Ask something big in a chat (a full plan, a detailed report) and press Team up. It keeps going if you leave.</p><Link className="btn primary" to="/"><Icon name="chat" />Open a chat</Link></section>
      ) : (
        <>
          <section className="radar-sum">
            <div className="card pad"><span className="l">Team ups</span><div className="big num">{items.length}</div><small className="faint">{done} finished</small></div>
            <div className="card pad"><span className="l">Votes cast</span><div className="big num">{board.reduce((n, m) => n + m.votes, 0)}</div><small className="faint">answers your teams wrote</small></div>
            <div className="card pad"><span className="l">Wins most</span><div className="big unset radar-name">{top ? top.source.split(' · ')[0] : '—'}</div><small className="faint">{top ? `${top.wins} of ${top.votes} picked` : 'No votes yet'}</small></div>
          </section>

          {board.length > 0 && (
            <section className="card">
              <div className="card-h pad"><h2 className="h2">Your model leaderboard</h2><span className="faint" style={{ fontSize: 12 }}>From your own Team ups</span></div>
              <div className="tu-scroll" tabIndex={0} role="region" aria-label="Your model leaderboard"><table className="tbl tu-board">
                <thead><tr><th scope="col">Model</th><th scope="col" className="n">Answers</th><th scope="col" className="n">Picked</th><th scope="col" className="n">Your picks</th><th scope="col" className="n">Win rate</th></tr></thead>
                <tbody>
                  {board.slice(0, 12).map((m) => (
                    <tr key={m.model || m.source}>
                      <td><div className="who"><Logo of={m.source === 'Hive free' ? 'house' : [m.model, m.source]} size={24} /><span><b>{m.source}</b><small className="faint mono">{m.model}</small></span></div></td>
                      <td className="n">{m.votes}</td><td className="n">{m.wins}</td><td className="n">{m.yours}</td>
                      <td className="n">{m.rate}%<span className="tu-bar" aria-hidden="true"><i style={{ width: `${m.rate}%` }} /></span></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </section>
          )}

          <section className="card">
            <div className="card-h pad"><h2 className="h2">History</h2></div>
            <ul className="tu-hist">
              {items.map((t) => (
                <li key={t.id}>
                  <Link to={`/c/${t.chatId}?team=${t.id}`}>
                    <Logo of={t.merge ? (t.merge.source === 'Hive free' ? 'house' : [t.merge.model, t.merge.source]) : 'house'} size={28} />
                    <span className="grow"><b>{t.ask}</b><small className="faint">{t.parts} {t.parts === 1 ? 'part' : 'parts'} · {t.models} {t.models === 1 ? 'AI' : 'AIs'} · <When ms={t.createdAt} />{t.note && t.state !== 'done' ? ` · ${t.note}` : ''}</small></span>
                    <span className={`tu-state ${t.state}`}>{STATE_LABEL[t.state]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      <section className="card">
        <div className="card-h pad"><h2 className="h2">Recipes</h2><span className="faint" style={{ fontSize: 12 }}>Saved splits: pick one in a Team up plan</span></div>
        {recipes.length === 0 ? <p className="faint pad" style={{ margin: 0, fontSize: 13 }}>None yet. In a Team up, press Save as recipe to keep its parts for next time.</p> : (
          <ul className="tu-recipes">
            {recipes.map((r) => (
              <li key={r.id}>
                <span className="tu-n">{r.parts.length}</span>
                <span className="grow"><b>{r.name}</b><small className="faint">{r.parts.join(' · ')}</small></span>
                <button className="btn quiet icon-only sm" aria-label={`Delete recipe ${r.name}`} onClick={() => void remove(r)}><Icon name="trash" size={14} /></button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
