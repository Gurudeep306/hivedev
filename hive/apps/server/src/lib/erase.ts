import type { Hive } from '../app.js';

/**
 * Removes one account. Their shared work (projects, work orders, runs, Playbooks) goes to `handTo`; everything
 * personal goes. Used by Admin → Delete and by the retention job. Sign them out first where a request is at hand.
 */
export function eraseUser(hive: Hive, id: string, handTo: string, actorId: string | null) {
  // Stop their active runs first: their agents and keys go with them.
  for (const r of hive.db.$client.prepare("select id from runs where user_id = ? and state in ('running','waiting','paused') and ended_at is null").all(id) as { id: string }[]) {
    const run = hive.engine.get(r.id); if (run) hive.engine.cancel(run, actorId ?? handTo, 'Stopped: the person who started it was removed');
  }
  hive.bridges.disconnectUser(id, 'This account was deleted.');
  const c = hive.db.$client;
  return c.transaction(() => {
    const n = (sqlText: string, ...a: unknown[]) => c.prepare(sqlText).run(...a).changes;
    const out = {
      projects: n('update projects set owner_id = ? where owner_id = ?', handTo, id),
      workOrders: n('update work_orders set user_id = ? where user_id = ?', handTo, id),
      runs: n('update runs set user_id = ? where user_id = ?', handTo, id),
      // A Playbook was signed by them: it moves, unsigned and off, until the new person signs it.
      playbooks: n('update playbooks set user_id = ?, signed_at = null, enabled = 0, next_run_at = null where user_id = ?', handTo, id),
    };
    n('update work_orders set signed_by = ? where signed_by = ?', handTo, id);
    n('update dossier_entries set user_id = ? where user_id = ?', handTo, id);
    // The new person joins each moved project (as its owner where they took it over).
    for (const p of c.prepare('select project_id, role from project_members where user_id = ?').all(id) as { project_id: string; role: string }[]) {
      n("insert into project_members (project_id, user_id, role, added_at) values (?, ?, ?, ?) on conflict do update set role = case when excluded.role = 'owner' then 'owner' else project_members.role end", p.project_id, handTo, p.role, Date.now());
    }
    n('update invites set used_by = null where used_by = ?', id);
    n('update invites set created_by = ? where created_by = ?', handTo, id);
    n('delete from challenges where user_id = ?', id);
    n('delete from sessions where user_id = ?', id);
    n('delete from settings where key in (?, ?, ?, ?, ?, ?)', `scout.${id}`, `memory.${id}`, `chat.prefs.${id}`, `chat.stars.${id}`, `box.${id}`, `box.gh.${id}`); // the cloud box itself is in their GitHub account
    n('delete from users where id = ?', id);
    return out;
  })();
}
