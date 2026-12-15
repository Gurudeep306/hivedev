import { Icon, Mark } from './icons';
import { HoneyStrap } from './HoneyStrap';
import '../styles/auth.css';

/**
 * The sign-in and sign-up frame: the honey strap on the left (see HoneyStrap), the form on the right.
 * On a phone the art becomes a short banner above the form.
 */
export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="signin">
      <div className="art">
        <HoneyStrap />
        <div className="brand"><Mark size={26} build />Hive</div>
        <div className="claim">
          <h2>All your AIs.<br /><span>One hive.</span></h2>
          <p><span><Icon name="lock" />Keys stay sealed</span><span><Icon name="fuel" />No extra AI bill</span><span><Icon name="github" />Open source</span></p>
        </div>
      </div>
      <div className="form-side">
        <div className="auth-card">{children}</div>
        <div className="form-foot"><span>{location.host}</span><span>AGPL-3.0</span></div>
      </div>
    </main>
  );
}
