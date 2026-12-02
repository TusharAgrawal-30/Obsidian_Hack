import { useT } from '../i18n.ts';
import { go } from '../nav.ts';
import { Link } from '../ui.tsx';

export function Home() {
  const { t } = useT();
  return (
    <>
      <section className="hero">
        <h1>{t('tagline')}</h1>
      </section>
      <button className="big-choice warn" onClick={() => go('/book')}>
        <strong>{t('need_kaarigar')}</strong>
        <span>{t('need_sub')}</span>
      </button>
      <button className="big-choice primary" onClick={() => go('/w')}>
        <strong>{t('i_am_kaarigar')}</strong>
        <span>{t('i_am_sub')}</span>
      </button>
      <section className="card flat">
        <h2>{t('how_title')}</h2>
        <ul className="how">
          <li>{t('how_1')}</li>
          <li>{t('how_2')}</li>
          <li>{t('how_3')}</li>
          <li>{t('how_4')}</li>
        </ul>
      </section>
      <p className="center">
        <Link to="/ops">{t('live_map')} →</Link>
        {'   '}
        <Link to="/monitor">{t('live_monitor')} →</Link>
      </p>
    </>
  );
}
