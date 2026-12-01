import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, clock, errorCode, ID_LABEL, type Card } from '../api.ts';
import { identityStatement, videoStatement } from '../card-text.ts';
import { go } from '../nav.ts';
import { Problem } from '../Problem.tsx';

const MARK_TEXT = { done: 'Done', not_done: 'Not done', cant_tell: "Can't tell" } as const;

const VERDICT = {
  valid: { title: 'Signature valid', text: 'This card has not been changed since HunarPass issued it.' },
  revoked: { title: 'Card withdrawn', text: 'The organisation that issued this card has withdrawn it. Do not rely on it.' },
  invalid_signature: {
    title: 'Signature does not match',
    text: 'Someone changed this card after it was issued. Do not rely on anything below.',
  },
} as const;

const longDate = (d: string | number) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

function Revoke({ credentialId, onDone }: { credentialId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    try {
      await api.revoke(credentialId, String(new FormData(e.currentTarget).get('reason')));
      onDone();
    } catch (err) {
      const code = errorCode(err);
      setError(
        code === 'invalid_request'
          ? 'Give a reason of at least three characters.'
          : code === 'sign_in'
            ? 'Your sign-in ran out. Sign in again, then withdraw the card.'
            : 'Could not withdraw the card. Check the connection and try again.',
      );
    }
  }

  if (!open) {
    return (
      <button className="link" onClick={() => setOpen(true)}>
        Withdraw this card
      </button>
    );
  }
  return (
    <form className="form revoke" onSubmit={submit}>
      <label>
        Reason, shown on the card
        <input name="reason" required minLength={3} maxLength={300} placeholder="e.g. Witness found the wrong worker on video" />
      </label>
      {error && <p className="error">{error}</p>}
      <button className="primary stop" type="submit">
        Withdraw the card
      </button>
    </form>
  );
}

export function CardPage({ credentialId }: { credentialId: string }) {
  const [data, setData] = useState<Card | null>(null);
  const [problem, setProblem] = useState<'missing' | 'unreachable' | null>(null);
  const [issuer, setIssuer] = useState(false);
  const player = useRef<HTMLVideoElement>(null);

  // "No such card" is a statement about the card, so it is shown only when the server says exactly that.
  function reload() {
    setProblem(null);
    api.card(credentialId).then(setData, (err) => setProblem(errorCode(err) === 'not_found' ? 'missing' : 'unreachable'));
  }

  useEffect(reload, [credentialId]);

  useEffect(() => {
    if (data) api.me().then((me) => setIssuer(me.org.id === data.issuerOrgId), () => setIssuer(false));
  }, [data?.issuerOrgId]);

  if (problem === 'unreachable') {
    return <Problem message="Could not check this card just now. This says nothing about the card itself." action="Try again" onAction={reload} />;
  }
  if (problem === 'missing') {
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
  const issued = longDate(card.issuedAt);

  function seek(second: number) {
    if (!player.current) return;
    player.current.currentTime = second;
    player.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  return (
    <section className="card-page">
      <div className={`verdict ${status === 'invalid_signature' ? 'invalid' : status}`}>
        <p className="verdict-title">{VERDICT[status].title}</p>
        <p>{VERDICT[status].text}</p>
        {status === 'revoked' && data.revoked && (
          <p>
            Withdrawn {longDate(data.revoked.at)}: {data.revoked.reason}
          </p>
        )}
      </div>

      <article className={`tag-card${valid ? '' : status === 'revoked' ? ' withdrawn' : ' void'}`}>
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
            <dd>{videoStatement(card)}</dd>
          </div>
          {card.challenge && (
            <div>
              <dt>Live instruction</dt>
              <dd>
                "{card.challenge.text}", done at {clock(card.challenge.at)}
              </dd>
            </div>
          )}
          {card.face && (
            <div>
              <dt>Same person</dt>
              <dd>The witness compared their photo of the worker with the start and end of the video</dd>
            </div>
          )}
          {card.idSeen && (
            <div>
              <dt>Photo ID seen</dt>
              <dd>{ID_LABEL[card.idSeen]}</dd>
            </div>
          )}
          <div>
            <dt>Spoken code</dt>
            <dd>{card.codeCheck === 'heard' ? 'Heard' : card.codeCheck === 'not_checked' ? 'Not checked' : 'Not heard'}</dd>
          </div>
        </dl>

        <h2>What the witness saw</h2>
        <ol className="evidence">
          {card.steps.map((s, i) => (
            <li key={s.id}>
              {data.evidence[s.id] && s.at != null ? (
                <button className="evidence-frame" onClick={() => seek(s.at!)}>
                  <img src={data.evidence[s.id]} alt={`Step ${i + 1} at ${clock(s.at)}, faces blurred`} loading="lazy" />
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
          valid && (
            <p className="muted">
              The video is not shared on this card.
              {Object.keys(data.evidence).length > 0 && ' Faces are blurred in the step photos above.'}
            </p>
          )
        )}

        <footer className="tag-foot">
          <p className="disclaimer">Verified practical demonstration. Not a licence.</p>
          <p className="muted">
            {identityStatement(card)} HunarPass keeps no ID numbers. Card {card.id}, signing key{' '}
            <a href="/keys" onClick={(e) => (e.preventDefault(), go('/keys'))}>
              {data.keyFingerprint}
            </a>
            .
          </p>
          {issuer && status === 'valid' && <Revoke credentialId={card.id} onDone={reload} />}
        </footer>
      </article>
    </section>
  );
}
