import { memo } from 'react';
import { Icon, Mark } from './icons';
import { LiveHive } from './Bees';

/** The honeycomb art, now alive: bees fly in and fill cells. Kept under its old name for existing pages. */
export const HoneyField = memo(function Field() { return <LiveHive />; });

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="signin">
      <div className="art">
        <HoneyField />
        <div className="brand"><Mark size={26} build />Hive</div>
        <div className="claim">
          <h2>The AIs you already pay for, <span>building as one hive.</span></h2>
          <p><span><Icon name="lock" />Your code stays yours</span><span><Icon name="github" />Open source</span><span><Icon name="fuel" />₹0 extra</span></p>
        </div>
      </div>
      <div className="form-side">
        {children}
        <div className="form-foot"><span>{location.host}</span><span>AGPL-3.0</span></div>
      </div>
    </main>
  );
}
