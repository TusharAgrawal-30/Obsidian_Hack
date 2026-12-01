import type { Lang } from './i18n.ts';

export function LangSwitch({ lang, onChange, note }: { lang: Lang; onChange: (lang: Lang) => void; note: string }) {
  return (
    <div className="lang-switch">
      <div role="group" aria-label="Language, भाषा" className="lang-buttons">
        <button type="button" lang="en" aria-pressed={lang === 'en'} onClick={() => onChange('en')}>
          English
        </button>
        <button type="button" lang="hi" aria-pressed={lang === 'hi'} onClick={() => onChange('hi')}>
          हिन्दी
        </button>
      </div>
      {note && <p className="lang-note">{note}</p>}
    </div>
  );
}
