import { Icon, Mark } from './icons';
import { HoneyLight } from './Bees';

export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="signin">
      <div className="art">
        <HoneyLight className="field" W={900} H={1100} r={26} cx={450} cy={700} sx={420} sy={330} fly={3} beeSize={1.7} bees={[[700, 860, 205, 1.5, true]]} />
        <div className="brand"><Mark size={26} build />Hive</div>
        <div className="claim">
          <h2>All your AIs.<br /><span>One hive.</span></h2>
          <p><span><Icon name="lock" />Keys stay sealed</span><span><Icon name="fuel" />No extra AI bill</span><span><Icon name="github" />Open source</span></p>
        </div>
      </div>
      <div className="form-side">
        {children}
        <div className="form-foot"><span>{location.host}</span><span>AGPL-3.0</span></div>
      </div>
    </main>
  );
}
