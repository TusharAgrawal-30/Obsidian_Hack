import { useEffect, useState } from 'react';
import type { Issue, Setup } from './api.ts';
import { shrink } from './device.ts';
import { useT } from './i18n.ts';
import { tradeIcon } from './ui.tsx';

// Trade first, then the issue: two taps, no typing.
export function IssuePicker({ setup, value, onChange, trades }: { setup: Setup; value: string | null; onChange: (issue: Issue) => void; trades?: string[] }) {
  const { pick } = useT();
  const allowed = setup.catalog.trades.filter((t) => !trades || trades.includes(t.id));
  const current = setup.catalog.issues.find((i) => i.id === value);
  const [trade, setTrade] = useState(current?.trade ?? allowed[0]?.id ?? '');
  useEffect(() => {
    if (current) setTrade(current.trade);
  }, [current]);
  return (
    <div className="stack">
      <div className="chips" role="group">
        {allowed.map((t) => (
          <button key={t.id} type="button" className="chip" aria-pressed={trade === t.id} onClick={() => setTrade(t.id)}>
            {tradeIcon(t.id)} {pick(t)}
          </button>
        ))}
      </div>
      <div className="chips" role="group">
        {setup.catalog.issues
          .filter((i) => i.trade === trade)
          .map((i) => (
            <button key={i.id} type="button" className="chip" aria-pressed={value === i.id} onClick={() => onChange(i)}>
              {pick(i)}
            </button>
          ))}
      </div>
    </div>
  );
}

// Opens the back camera on phones; a file picker on laptops. Hands back a shrunk JPEG.
export function PhotoPick({ label, onPhoto, photo }: { label: string; onPhoto: (b: Blob) => void; photo: Blob | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!photo) return setUrl(null);
    const u = URL.createObjectURL(photo);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [photo]);
  return (
    <label className="photo-pick">
      {url ? <img src={url} alt="" /> : <span>📷 {label}</span>}
      <input
        type="file"
        accept="image/*"
        capture="environment"
        aria-label={label}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) onPhoto(await shrink(f));
          e.target.value = '';
        }}
      />
    </label>
  );
}
