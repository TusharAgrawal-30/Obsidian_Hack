import '@fontsource-variable/anek-devanagari';
import './styles.css';
import './theme.css';
import { StrictMode, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { LangContext, storedLang, type Lang } from './i18n.ts';
import { LangSwitch } from './LangSwitch.tsx';
import { Link } from './ui.tsx';
import { Home } from './pages/Home.tsx';
import { Landing } from './pages/Landing.tsx';
import { Hub } from './pages/Hub.tsx';
import { Worker } from './pages/Worker.tsx';
import { Book } from './pages/Book.tsx';
import { Track } from './pages/Track.tsx';
import { Confirm } from './pages/Confirm.tsx';
import { Receipt } from './pages/Receipt.tsx';
import { Khata } from './pages/Khata.tsx';
import { Kamai } from './pages/Kamai.tsx';
import { Ops } from './pages/Ops.tsx';
import { Monitor } from './pages/Monitor.tsx';
import { Pulse } from './pages/Pulse.tsx';
import { Referral } from './pages/Referral.tsx';

function route(path: string) {
  const [, first, id] = path.split('/');
  switch (first) {
    case '':
      return <Hub />;
    case 'story':
      return <Landing />;
    case 'start':
      return <Home />;
    case 'w':
      return <Worker />;
    case 'book':
      return <Book />;
    case 't':
      return id ? <Track id={id} /> : <Home />;
    case 'j':
      return id ? <Confirm id={id} /> : <Home />;
    case 'r':
      return id ? <Receipt id={id} /> : <Home />;
    case 'k':
      return id ? <Khata id={id} /> : <Home />;
    case 'm':
      return id ? <Kamai id={id} /> : <Home />;
    case 'p':
      return id ? <Pulse id={id} /> : <Home />;
    case 'f':
      return id ? <Referral id={id} /> : <Home />;
    case 'ops':
      return <Ops />;
    case 'monitor':
      return <Monitor />;
    default:
      return <Home />;
  }
}

function App() {
  const [path, setPath] = useState(location.pathname);
  const [lang, setLangState] = useState<Lang>(storedLang());
  useEffect(() => {
    // Cross-fade between pages where the browser can. The update is flushed inside the transition so the
    // browser captures the old and new page.
    const on = () => {
      const next = location.pathname;
      const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (motion && 'startViewTransition' in document) {
        (document as Document & { startViewTransition: (cb: () => void) => unknown }).startViewTransition(() => flushSync(() => setPath(next)));
      } else {
        setPath(next);
      }
    };
    addEventListener('popstate', on);
    return () => removeEventListener('popstate', on);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const setLang = (l: Lang) => {
    localStorage.setItem('hg_lang', l);
    setLangState(l);
  };
  const wide = path === '/ops' || path === '/monitor';
  // The hub and the story page bring their own navigation and theme.
  if (path === '/' || path === '/story') {
    return (
      <LangContext.Provider value={{ lang, setLang }}>
        {path === '/' ? <Hub /> : <Landing />}
      </LangContext.Provider>
    );
  }
  return (
    <LangContext.Provider value={{ lang, setLang }}>
      <header className="top">
        <Link to="/start" className="brand">
          <img src="/icon.svg" alt="" width={32} height={32} />
          <span>HunarGo</span>
        </Link>
        <LangSwitch lang={lang} onChange={setLang} note="" />
      </header>
      <main className={wide ? 'wide' : ''} key={path}>
        {route(path)}
      </main>
    </LangContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
