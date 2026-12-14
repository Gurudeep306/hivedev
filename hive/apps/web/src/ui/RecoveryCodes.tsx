import { Icon } from './icons';

export function RecoveryCodes({ codes }: { codes: string[] }) {
  const text = `Hive recovery codes (${location.host})\nEach code works once.\n\n${codes.join('\n')}\n`;
  return (
    <div className="codes">
      <ol>{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ol>
      <div className="row gap8">
        <button className="btn ghost sm" onClick={() => void navigator.clipboard.writeText(text)}><Icon name="copy" />Copy all</button>
        <a className="btn ghost sm" download="hive-recovery-codes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}><Icon name="download" />Download</a>
      </div>
    </div>
  );
}
