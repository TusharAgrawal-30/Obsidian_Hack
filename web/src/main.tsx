import '@fontsource-variable/anek-latin/wdth.css';
import './styles.css';
import './theme.css';
import { Component, StrictMode, useEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { StartPage } from './pages/StartPage.tsx';
import { RecordPage } from './pages/RecordPage.tsx';
import { ReviewPage } from './pages/ReviewPage.tsx';
import { CardPage } from './pages/CardPage.tsx';
import { KeysPage } from './pages/KeysPage.tsx';
import { DeletePage } from './pages/DeletePage.tsx';
import { Problem } from './Problem.tsx';
import { go } from './nav.ts';
import { FieldStrip, ReferralPage, useHunarGo } from './setu.tsx';

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <Problem message="This page stopped working." action="Reload" onAction={() => location.reload()} />;
  }
}

function App() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    // Cross-fade between pages where the browser can; the update is flushed inside the transition.
    const onPop = () => {
      const next = location.pathname;
      const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (motion && 'startViewTransition' in document) {
        (document as Document & { startViewTransition: (cb: () => void) => unknown }).startViewTransition(() => flushSync(() => setPath(next)));
      } else {
        setPath(next);
      }
    };
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  const [, page, id] = path.split('/');
  const isCard = page === 'c' && id;
  const hunargo = useHunarGo();

  return (
    <>
      {!isCard && (
        <header className="masthead">
          <a href="/" onClick={(e) => (e.preventDefault(), go('/'))} className="wordmark">
            HunarPass
          </a>
          <span className="masthead-note">Practical assessment record</span>
          {hunargo && (
            <a className="masthead-go" href={hunargo}>
              Hunar home
            </a>
          )}
        </header>
      )}
      <main>
        <Boundary key={path}>
          {page === 's' && id ? (
            <RecordPage key={id} sessionId={id} />
          ) : page === 'a' && id ? (
            <ReviewPage key={id} assessmentId={id} />
          ) : isCard ? (
            <>
              <CardPage key={id} credentialId={id} />
              <FieldStrip key={`f-${id}`} credentialId={id} />
            </>
          ) : page === 'g' && id ? (
            <ReferralPage key={id} referralId={id} />
          ) : page === 'd' && id ? (
            <DeletePage key={id} credentialId={id} />
          ) : page === 'keys' ? (
            <KeysPage />
          ) : (
            <StartPage />
          )}
        </Boundary>
      </main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
