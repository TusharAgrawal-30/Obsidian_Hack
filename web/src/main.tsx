import '@fontsource-variable/anek-latin/wdth.css';
import './styles.css';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StartPage } from './pages/StartPage.tsx';
import { RecordPage } from './pages/RecordPage.tsx';
import { ReviewPage } from './pages/ReviewPage.tsx';
import { CardPage } from './pages/CardPage.tsx';
import { go } from './nav.ts';

function App() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const onPop = () => setPath(location.pathname);
    addEventListener('popstate', onPop);
    return () => removeEventListener('popstate', onPop);
  }, []);

  const [, page, id] = path.split('/');
  const isCard = page === 'c' && id;

  return (
    <>
      {!isCard && (
        <header className="masthead">
          <a href="/" onClick={(e) => (e.preventDefault(), go('/'))} className="wordmark">
            HunarPass
          </a>
          <span className="masthead-note">Practical assessment record</span>
        </header>
      )}
      <main>
        {page === 's' && id ? (
          <RecordPage key={id} sessionId={id} />
        ) : page === 'a' && id ? (
          <ReviewPage key={id} assessmentId={id} />
        ) : isCard ? (
          <CardPage key={id} credentialId={id} />
        ) : (
          <StartPage />
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
