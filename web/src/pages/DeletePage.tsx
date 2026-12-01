import { useState } from 'react';
import { api, errorCode } from '../api.ts';
import { useText, type TextKey } from '../i18n.ts';
import { LangSwitch } from '../LangSwitch.tsx';
import { go } from '../nav.ts';

export function DeletePage({ credentialId }: { credentialId: string }) {
  const { lang, setLang, t } = useText();
  // The key travels after the #, so it never reaches the server's logs or other sites.
  const [key] = useState(() => decodeURIComponent(location.hash.slice(1)));
  const [sure, setSure] = useState(false);
  const [state, setState] = useState<'ready' | 'busy' | 'done'>('ready');
  const [error, setError] = useState<TextKey | null>(key ? null : 'delete_no_key');

  async function remove() {
    setState('busy');
    setError(null);
    try {
      await api.deleteData(credentialId, key);
      history.replaceState(null, '', location.pathname);
      setState('done');
    } catch (err) {
      setError(errorCode(err) === 'wrong_key' ? 'delete_wrong_key' : 'delete_failed');
      setState('ready');
    }
  }

  return (
    <section className="sheet narrow">
      <LangSwitch lang={lang} onChange={setLang} note={t('lang_note')} />
      <h1>{t('delete_title')}</h1>
      {state === 'done' ? (
        <div className="result done" role="status">
          <p className="result-title">{t('delete_done')}</p>
          <p>
            <a href={`/c/${credentialId}`} onClick={(e) => (e.preventDefault(), go(`/c/${credentialId}`))}>
              {t('delete_done_card')}
            </a>
          </p>
        </div>
      ) : (
        <>
          <p className="lede">{t('delete_intro')}</p>
          <p>{t('delete_removes')}</p>
          <ul className="delete-list">
            <li>{t('delete_video')}</li>
            <li>{t('delete_photos')}</li>
            <li>{t('delete_name')}</li>
          </ul>
          <p>{t('delete_keeps')}</p>
          <p>
            <strong>{t('delete_card_stops')}</strong>
          </p>
          {key && (
            <div className="form">
              <label className="check">
                <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
                <span>{t('delete_confirm')}</span>
              </label>
              <button className="primary stop" disabled={!sure || state === 'busy'} onClick={remove}>
                {state === 'busy' ? t('deleting') : t('delete_button')}
              </button>
            </div>
          )}
          {error && (
            <p className="error" role="alert">
              {t(error)}
            </p>
          )}
        </>
      )}
    </section>
  );
}
