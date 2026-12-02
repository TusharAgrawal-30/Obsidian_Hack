import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, clock, errorCode, type Card, type SignedCard } from '../api.ts';
import { identityStatement, videoStatement } from '../card-text.ts';
import { useText, type Lang, type TextKey } from '../i18n.ts';
import { LangSwitch } from '../LangSwitch.tsx';
import { hangCard, useGSAP } from '../motion.ts';
import { go } from '../nav.ts';
import { Problem } from '../Problem.tsx';

const MARK_KEY = { done: 'mark_done', not_done: 'mark_not_done', cant_tell: 'mark_cant_tell' } as const;
const CODE_KEY = { heard: 'code_heard', not_heard: 'code_not_heard', not_checked: 'code_not_checked' } as const;

const VERDICT: Record<SignedCard['status'], { title: TextKey; text: TextKey }> = {
  valid: { title: 'valid_title', text: 'valid_text' },
  revoked: { title: 'revoked_title', text: 'revoked_text' },
  invalid_signature: { title: 'invalid_title', text: 'invalid_text' },
};

const longDate = (d: string | number, lang: Lang) =>
  new Date(d).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

// For the issuing organisation's staff, so it stays in English.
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
  const { lang, setLang, t } = useText();
  const [data, setData] = useState<Card | null>(null);
  const [problem, setProblem] = useState<'missing' | 'unreachable' | null>(null);
  const [issuer, setIssuer] = useState(false);
  const player = useRef<HTMLVideoElement>(null);
  const page = useRef<HTMLElement>(null);
  const loaded = Boolean(data && data.status !== 'deleted');

  useGSAP(
    () => {
      const find = (selector: string) => page.current?.querySelector(selector) ?? null;
      if (loaded) hangCard(find('.verdict'), find('.tag-card'), find('.stamp'));
    },
    { dependencies: [loaded], scope: page },
  );

  // "No such card" is a statement about the card, so it is shown only when the server says exactly that.
  function reload() {
    setProblem(null);
    api.card(credentialId).then(setData, (err) => setProblem(errorCode(err) === 'not_found' ? 'missing' : 'unreachable'));
  }

  useEffect(reload, [credentialId]);

  useEffect(() => {
    if (data) api.me().then((me) => setIssuer(me.org.id === data.issuerOrgId), () => setIssuer(false));
  }, [data?.issuerOrgId]);

  const languages = <LangSwitch lang={lang} onChange={setLang} note={t('lang_note')} />;

  if (problem === 'unreachable') return <Problem message={t('card_unreachable')} action={t('try_again')} onAction={reload} />;
  if (problem === 'missing') {
    return (
      <section className="card-page">
        {languages}
        <div className="verdict invalid">
          <p className="verdict-title">{t('no_card_title')}</p>
          <p>{t('no_card_text')}</p>
        </div>
      </section>
    );
  }
  if (!data) return <p className="page-note">{t('checking_card')}</p>;

  if (data.status === 'deleted') {
    return (
      <section className="card-page">
        {languages}
        <div className="verdict deleted">
          <p className="verdict-title">{t('deleted_title')}</p>
          <p>{data.deletedAt ? t('deleted_text', { date: longDate(data.deletedAt, lang) }) : t('deleted_text_undated')}</p>
        </div>
      </section>
    );
  }

  const { card, status, hi } = data;
  const valid = status === 'valid';
  // Hindi is shown only where the server confirmed it matches the signed English.
  const local = lang === 'hi' ? hi : null;

  function seek(second: number) {
    if (!player.current) return;
    player.current.currentTime = second;
    player.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  return (
    <section className="card-page" ref={page}>
      {languages}
      <div role="status" className={`verdict ${status === 'invalid_signature' ? 'invalid' : status}`}>
        <p className="verdict-title">{t(VERDICT[status].title)}</p>
        <p>{t(VERDICT[status].text)}</p>
        {status === 'revoked' && data.revoked && <p>{t('withdrawn_on', { date: longDate(data.revoked.at, lang), reason: data.revoked.reason })}</p>}
      </div>

      {valid && data.jobs.good + data.jobs.poor > 0 && (
        <section className={`trust${data.jobs.underReview ? ' under-review' : ''}`}>
          <h2>{t('jobs_title')}</h2>
          <p className="trust-counts">
            <span className="good-text">
              <strong>{data.jobs.good}</strong> {t('jobs_good')}
            </span>
            <span className="poor-text">
              <strong>{data.jobs.poor}</strong> {t('jobs_poor')}
            </span>
          </p>
          <div className="trust-bar" aria-hidden="true">
            <span style={{ flexGrow: data.jobs.good }} className="good" />
            <span style={{ flexGrow: data.jobs.poor }} className="poor" />
          </div>
          {data.jobs.underReview && <p className="flag-note">{t('jobs_under_review')}</p>}
          <p className="muted">{t('jobs_source')}</p>
        </section>
      )}

      <article className={`tag-card${valid ? '' : status === 'revoked' ? ' withdrawn' : ' void'}`}>
        <div className="tag-top">
          <div>
            <p className="tag-trade">{local?.trade ?? card.trade}</p>
            <h1 className="tag-name">{card.worker}</h1>
            <p className="tag-task">{local?.task ?? card.task}</p>
          </div>
          <img className="qr" src={`/api/credentials/${card.id}/qr.svg`} alt={t('qr_alt')} width={132} height={132} />
        </div>

        {card.draftRubric && <p className="draft-note">{t('draft_task')}</p>}

        <dl className="tag-facts">
          <div>
            <dt>{t('result')}</dt>
            <dd className="stamp">{t('passed')}</dd>
          </div>
          <div>
            <dt>{t('witnessed_by')}</dt>
            <dd>
              {card.witness.name}
              <br />
              <span className="muted">{card.witness.role}</span>
            </dd>
          </div>
          <div>
            <dt>{t('batch_label')}</dt>
            <dd>{card.batch}</dd>
          </div>
          <div>
            <dt>{t('issued')}</dt>
            <dd>{longDate(card.issuedAt, lang)}</dd>
          </div>
          <div>
            <dt>{t('video')}</dt>
            <dd>{t(videoStatement(card))}</dd>
          </div>
          {card.challenge && (
            <div>
              <dt>{t('live_instruction')}</dt>
              <dd>{t('done_at', { text: card.challenge.text, time: clock(card.challenge.at) })}</dd>
            </div>
          )}
          {card.face && (
            <div>
              <dt>{t('same_person')}</dt>
              <dd>{t('same_person_text')}</dd>
            </div>
          )}
          {card.idSeen && (
            <div>
              <dt>{t('id_seen')}</dt>
              <dd>{t(`id_${card.idSeen}`)}</dd>
            </div>
          )}
          <div>
            <dt>{t('spoken_code')}</dt>
            <dd>{t(CODE_KEY[card.codeCheck])}</dd>
          </div>
        </dl>

        <h2>{t('what_seen')}</h2>
        <ol className="evidence">
          {card.steps.map((s, i) => (
            <li key={s.id}>
              {data.evidence[s.id] && s.at != null ? (
                <button className="evidence-frame" onClick={() => seek(s.at!)}>
                  <img src={data.evidence[s.id]} alt={t('step_photo_alt', { n: i + 1, time: clock(s.at) })} loading="lazy" />
                  <span className="t">{clock(s.at!)}</span>
                </button>
              ) : (
                <span className="evidence-frame empty">{s.at != null ? clock(s.at) : t('no_time')}</span>
              )}
              <span className="n">{i + 1}</span>
              <span className="evidence-label">{local?.steps[s.id] ?? s.label}</span>
              <span className={`evidence-mark ${s.mark}`}>{t(MARK_KEY[s.mark])}</span>
            </li>
          ))}
        </ol>
        {local && <p className="muted">{t('steps_in_english')}</p>}

        {data.video ? (
          <video ref={player} src={data.video} controls playsInline className="player" />
        ) : (
          valid && (
            <p className="muted">
              {t('video_not_shared')}
              {Object.keys(data.evidence).length > 0 && ` ${t('faces_blurred')}`}
            </p>
          )
        )}

        <footer className="tag-foot">
          <p className="disclaimer">{t('disclaimer')}</p>
          <p className="muted">
            {t(identityStatement(card))} {t('card_footer', { id: card.id })}{' '}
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
