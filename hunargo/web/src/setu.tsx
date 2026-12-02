import { useState } from 'react';
import { api, errorText, type JobView, type Mark, type PassStatus, type PassView, type Setup } from './api.ts';
import { useLoad } from './hooks.ts';
import { useT, type Lang } from './i18n.ts';
import { go } from './nav.ts';
import { PhotoPick } from './pickers.tsx';
import { ErrorLine, Link } from './ui.tsx';

// Setu (सेतु): the bridge between a HunarPass test-day card and HunarGo field work.

export const day = (ms: number | string, lang: Lang) =>
  new Date(ms).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const STATUS_KEY = {
  live: 'pass_live',
  test_only: 'pass_test_only',
  fading: 'pass_fading',
  under_review: 'pass_under_review',
  revoked: 'pass_revoked',
} as const satisfies Record<PassStatus, string>;

export function PassBadge({ pass }: { pass: PassView }) {
  const { t, pick, lang } = useT();
  return (
    <Link to={`/p/${pass.credentialId}`} className={`pass ${pass.status}`}>
      <span className="pass-dot" aria-hidden />
      <span>
        <strong>HunarPass · {pick({ en: pass.task, hi: pass.taskHi })}</strong>
        <br />
        <span className="small">{t(STATUS_KEY[pass.status], { d: day(pass.lastProvenAt, lang) })}</span>
      </span>
    </Link>
  );
}

export function MarkChip({ mark, by }: { mark: Mark; by: 'ai' | 'none' }) {
  const { t } = useT();
  if (by === 'none') return <span className="badge">{t('mark_none')}</span>;
  const cls = mark === 'done' ? 'ok' : mark === 'not_done' ? 'bad' : 'wait';
  const icon = mark === 'done' ? '✓' : mark === 'not_done' ? '✕' : '?';
  return (
    <span className={`badge ${cls}`} title={t('ai_mark')}>
      {icon} {t(mark === 'done' ? 'mark_done' : mark === 'not_done' ? 'mark_not_done' : 'mark_cant_tell')}
    </span>
  );
}

type Shot = { id: string; en: string; hi: string; mark: Mark; by: 'ai' | 'none'; note?: string; noteHi?: string; photo: string };

// What the customer (and anyone holding the receipt) sees: the work behind the wall, step by step.
export function XrayShots({ title, task, steps }: { title: string; task: { en: string; hi: string }; steps: Shot[] }) {
  const { t, pick } = useT();
  if (!steps.length) return null;
  return (
    <section className="xray">
      <h2>🩻 {title}</h2>
      <p className="small muted">{t('xray_checked', { task: pick(task) })}</p>
      <ol className="xray-grid">
        {steps.map((s, i) => (
          <li key={s.id}>
            <XrayImg src={s.photo} />
            <div className="small">
              <strong>
                {i + 1}. {pick(s)}
              </strong>
            </div>
            <MarkChip mark={s.mark} by={s.by} />
            {s.note && <div className="small muted">{pick({ en: s.note, hi: s.noteHi ?? s.note })}</div>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function XrayImg({ src }: { src: string }) {
  const { t } = useT();
  const [gone, setGone] = useState(false);
  if (gone || !src) return <div className="xray-ph">🔒 {t('photo_missing')}</div>;
  return <img src={src} alt="" loading="lazy" onError={() => setGone(true)} />;
}

export function jobShots(job: JobView): Shot[] {
  return (job.xray?.steps ?? []).flatMap((s) => (s.shot ? [{ id: s.id, en: s.en, hi: s.hi, ...s.shot }] : []));
}

// The worker's side on a live job: one photo per HunarPass rubric step, pre-marked by the AI co-assessor.
export function XrayChecklist({ job, onChange }: { job: JobView; onChange: () => void }) {
  const { t, pick } = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [local, setLocal] = useState<Record<string, Blob>>({});
  const x = job.xray;
  if (!x) return null;
  const upload = async (step: string, blob: Blob) => {
    setLocal((l) => ({ ...l, [step]: blob }));
    setBusy(step);
    setError(null);
    try {
      await api('POST', `/jobs/${job.id}/xray/${step}`, undefined, blob);
      onChange();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const done = x.steps.filter((s) => s.shot).length;
  return (
    <div className="xray worker">
      <div className="row spread">
        <h3>🩻 {t('xray')}</h3>
        <span className={`badge ${done === x.steps.length ? 'ok' : 'wait'}`}>
          {done}/{x.steps.length}
        </span>
      </div>
      <p className="small muted">{t('xray_sub', { task: pick({ en: x.task, hi: x.taskHi }) })}</p>
      <ol className="xray-steps">
        {x.steps.map((s, i) => (
          <li key={s.id} className={s.shot ? 'shot' : ''}>
            <div>
              <strong>
                {i + 1}. {pick(s)}
              </strong>
              {s.shot && (
                <div>
                  <MarkChip mark={s.shot.mark} by={s.shot.by} />
                  {s.shot.note && <span className="small muted"> {pick({ en: s.shot.note, hi: s.shot.noteHi })}</span>}
                </div>
              )}
            </div>
            <PhotoPick
              label={busy === s.id ? t('loading') : s.shot ? t('retake_photo') : t('photo_step')}
              photo={local[s.id] ?? null}
              onPhoto={(b) => void upload(s.id, b)}
            />
          </li>
        ))}
      </ol>
      <ErrorLine code={error} />
    </div>
  );
}

type SetuData = {
  issuer: string;
  demoIssuer: boolean;
  rubrics: {
    rubric: { id: string; task: string; taskHi: string; trade: string; gated: string[]; covers: string[] };
    pass: PassView | null;
    referral: { clean: number; needed: number; ready: boolean; receiptIds: string[] } | null;
    ticket: { id: string; path: string } | null;
    demand: { radiusKm: number; jobs30d: number; liveCardsNearby: number };
  }[];
};

// The worker's dashboard panel: link a card, watch it stay alive, or earn the test from field work.
export function SetuPanel({ setup, onChange }: { setup: Setup; onChange: () => void }) {
  const { t, pick } = useT();
  const { data, error, reload } = useLoad<SetuData>('/worker/setu');
  // A HunarPass card page sends the worker here as /w?card=<id>, so the link is filled in for them.
  const [link, setLink] = useState(() => new URLSearchParams(location.search).get('card')?.slice(0, 200) ?? '');
  const fromPass = new URLSearchParams(location.search).has('card');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const issueName = (id: string) => {
    const i = setup.catalog.issues.find((x) => x.id === id);
    return i ? pick(i) : id;
  };
  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
    } catch (e) {
      setActionError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  if (error) return <ErrorLine code={error} />;
  if (!data) return null;
  return (
    <section className="card setu">
      <h2>🌉 {t('setu')}</h2>
      <p className="small muted">{t('setu_sub')}</p>

      {data.rubrics.map(({ rubric, pass, referral, ticket, demand }) => (
        <div key={rubric.id} className="setu-row">
          {pass ? (
            <>
              <PassBadge pass={pass} />
              <p className="small">
                {t('held', { n: pass.held })} · {t('came_back_n', { n: pass.cameBack })} · {t('pending_n', { n: pass.pending })}
                {pass.stepsShown > 0 && <> · {t('steps_done', { p: Math.round((pass.stepsDone / pass.stepsShown) * 100) })}</>}
              </p>
              {(pass.status === 'live' || pass.status === 'test_only') && <HalfLife pass={pass} />}
              {rubric.gated.length > 0 && (
                <p className={`small ${pass.usable ? 'ok-text' : 'error'}`}>
                  {pass.usable
                    ? `🔓 ${t('unlocks', { list: rubric.gated.map(issueName).join(', ') })}`
                    : `🔒 ${t('gated_locked', { list: rubric.gated.map(issueName).join(', ') })}`}
                </p>
              )}
            </>
          ) : (
            <h3>{pick({ en: rubric.task, hi: rubric.taskHi })}</h3>
          )}
          {referral && (
            <div className="referral">
              <strong>🎟 {t('referral_title')}</strong>
              <div className="meter" aria-hidden>
                <div style={{ width: `${Math.min(100, (referral.clean / referral.needed) * 100)}%` }} />
              </div>
              <p className="small">{t('referral_progress', { n: Math.min(referral.clean, referral.needed), total: referral.needed })}</p>
              <p className="hint">{t('referral_why')}</p>
              {ticket ? (
                <Link to={ticket.path} className="button go block">
                  {t('referral_open')} →
                </Link>
              ) : (
                <button
                  className="primary block"
                  disabled={busy || !referral.ready}
                  onClick={() =>
                    act(async () => {
                      const r = await api<{ path: string }>('POST', '/worker/referral', { rubricId: rubric.id });
                      go(r.path);
                    })
                  }
                >
                  {t('referral_get')}
                </button>
              )}
              {!pass && rubric.gated.length > 0 && <p className="small error">🔒 {t('gated_locked', { list: rubric.gated.map(issueName).join(', ') })}</p>}
            </div>
          )}
          <p className="small muted">📈 {t('demand', { jobs: demand.jobs30d, km: demand.radiusKm, cards: demand.liveCardsNearby })}</p>
        </div>
      ))}

      <form
        className="link-card"
        onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            await api('POST', '/worker/cards', { link: link.trim() });
            setLink('');
            if (fromPass) history.replaceState(null, '', location.pathname);
            reload();
            onChange();
          });
        }}
      >
        <label htmlFor="card-link">{t('link_card')}</label>
        {fromPass && link && <p className="small ok-text">{t('from_pass')}</p>}
        <div className="row">
          <input id="card-link" autoFocus={fromPass} value={link} onChange={(e) => setLink(e.target.value)} placeholder={t('link_card_ph')} autoCapitalize="none" />
          <button className="secondary" disabled={busy || link.trim().length < 4}>
            {t('link')}
          </button>
        </div>
        {data.demoIssuer && <p className="hint">{t('demo_issuer')}</p>}
      </form>
      <ErrorLine code={actionError} />
    </section>
  );
}

// How long the card stays alive without another job proving it.
export function HalfLife({ pass }: { pass: PassView }) {
  const { t, lang } = useT();
  const now = Date.now();
  const span = Math.max(1, pass.fadesAt - pass.lastProvenAt);
  const left = Math.max(0, Math.min(1, (pass.fadesAt - now) / span));
  return (
    <div className="halflife">
      <div className="meter" aria-hidden>
        <div style={{ width: `${left * 100}%` }} />
      </div>
      <p className="small muted">{t('fades_on', { d: day(pass.fadesAt, lang) })}</p>
    </div>
  );
}
