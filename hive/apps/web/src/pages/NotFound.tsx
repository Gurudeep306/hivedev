import { useEffect } from 'react';
import { Link, useLocation } from 'react-router';
import { RestingBee } from '../ui/Bees';
import { Icon } from '../ui/icons';
import { useCrumb } from '../ui/crumb';

/** A link that leads nowhere: say so plainly, and offer the likely ways on. */
export function NotFound() {
  const loc = useLocation();
  useCrumb('Not found');
  useEffect(() => { document.title = 'Not found · Hive'; });
  return (
    <section className="card pad empty-ring nf">
      <RestingBee />
      <p className="eyebrow nf-code">404</p>
      <h1>This page doesn’t exist</h1>
      <p className="faint">Nothing lives at <code>{loc.pathname}</code>. It may have moved, or the link was mistyped.</p>
      <div className="row gap8 nf-actions">
        <Link className="btn primary" to="/"><Icon name="home" />Go home</Link>
        <Link className="btn ghost" to="/runs"><Icon name="runs" />Runs</Link>
      </div>
    </section>
  );
}
