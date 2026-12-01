import { useEffect, useRef, useState } from 'react';
import { api, clock, type Card } from '../api.ts';

const MARK_TEXT = { done: 'Done', not_done: 'Not done', cant_tell: "Can't tell" } as const;

export function CardPage({ credentialId }: { credentialId: string }) {
  const [data, setData] = useState<Card | null>(null);
  const [missing, setMissing] = useState(false);
  const player = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    api.card(credentialId).then(setData, () => setMissing(true));
  }, [credentialId]);

  if (missing) {
    return (
      <section className="card-page">
        <div className="verdict invalid">
          <p className="verdict-title">No such card</p>
          <p>Nothing was issued under this link. Treat any paper copy of it as unverified.</p>
        </div>
      </section>
    );
  }
  if (!data) return <p className="page-note">Checking the signature</p>;

  const { card, status } = data;
  const valid = status === 'valid';
  const issued = new Date(card.issuedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

  function seek(second: number) {
    if (!player.current) return;
    player.current.currentTime = second;
    player.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  return (
    <section className="card-page">
      <div className={`verdict ${valid ? 'valid' : 'invalid'}`}>
        <p className="verdict-title">{valid ? 'Signature valid' : 'Signature does not match'}</p>
        <p>
          {valid
            ? 'This card has not been changed since HunarPass issued it.'
            : 'Someone changed this card after it was issued. Do not rely on anything below.'}
        </p>
      </div>

      <article className={`tag-card${valid ? '' : ' void'}`}>
        <div className="tag-top">
          <div>
            <p className="tag-trade">{card.trade}</p>
            <h1 className="tag-name">{card.worker}</h1>
            <p className="tag-task">{card.task}</p>
          </div>
          <img className="qr" src={`/api/credentials/${card.id}/qr.svg`} alt="QR code linking to this page" width={132} height={132} />
        </div>

        <dl className="tag-facts">
          <div>
            <dt>Result</dt>
            <dd className="stamp">Passed</dd>
          </div>
          <div>
            <dt>Witnessed by</dt>
            <dd>
              {card.witness.name}
              <br />
              <span className="muted">{card.witness.role}</span>
            </dd>
          </div>
          <div>
            <dt>Batch</dt>
            <dd>{card.batch}</dd>
          </div>
          <div>
            <dt>Issued</dt>
            <dd>{issued}</dd>
          </div>
          <div>
            <dt>Video</dt>
            <dd>{card.source === 'camera' ? 'Recorded live in the app' : 'Uploaded file, not recorded live'}</dd>
          </div>
          <div>
            <dt>Spoken code</dt>
            <dd>{card.codeCheck === 'heard' ? 'Heard' : card.codeCheck === 'not_checked' ? 'Not checked' : 'Not heard'}</dd>
          </div>
        </dl>

        <h2>What the witness saw</h2>
        <ol className="evidence">
          {card.steps.map((s, i) => (
            <li key={s.id}>
              {data.frames[s.at ?? -1] ? (
                <button className="evidence-frame" onClick={() => seek(s.at!)}>
                  <img src={data.frames[s.at!]} alt={`Video at ${clock(s.at!)}`} loading="lazy" />
                  <span className="t">{clock(s.at!)}</span>
                </button>
              ) : (
                <span className="evidence-frame empty">{s.at != null ? clock(s.at) : 'no time'}</span>
              )}
              <span className="n">{i + 1}</span>
              <span className="evidence-label">{s.label}</span>
              <span className={`evidence-mark ${s.mark}`}>{MARK_TEXT[s.mark]}</span>
            </li>
          ))}
        </ol>

        {data.video ? (
          <video ref={player} src={data.video} controls playsInline className="player" />
        ) : (
          valid && <p className="muted">The worker chose not to share the video. The steps and times above are the record.</p>
        )}

        <footer className="tag-foot">
          <p className="disclaimer">Verified practical demonstration. Not a licence.</p>
          <p className="muted">
            The witness checked who did the task. HunarPass does not check faces or ID documents. Card {card.id}, signing key{' '}
            {data.keyFingerprint}.
          </p>
        </footer>
      </article>
    </section>
  );
}
