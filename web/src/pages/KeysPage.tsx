import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import { Problem } from '../Problem.tsx';

type Keys = { algorithm: string; fingerprint: string; publicKeyPem: string };

export function KeysPage() {
  const [keys, setKeys] = useState<Keys | null>(null);

  const [failed, setFailed] = useState(false);

  function load() {
    setFailed(false);
    api.keys().then(setKeys, () => setFailed(true));
  }

  useEffect(load, []);

  if (failed) return <Problem message="Could not load the signing key." action="Try again" onAction={load} />;
  if (!keys) return <p className="page-note">Loading</p>;

  return (
    <section className="sheet narrow">
      <h1>Signing key</h1>
      <p className="lede">
        Every card is signed with this key. You can check a card yourself without trusting this website.
      </p>
      <dl className="key-facts">
        <dt>Algorithm</dt>
        <dd>{keys.algorithm}</dd>
        <dt>Fingerprint</dt>
        <dd>{keys.fingerprint}</dd>
      </dl>
      <pre className="pem">{keys.publicKeyPem}</pre>
      <h2>How to check a card</h2>
      <ol className="instructions">
        <li>
          Fetch <code>/api/credentials/&lt;card id&gt;</code>. It returns <code>card</code> and <code>signature</code>.
        </li>
        <li>Write <code>card</code> as JSON with keys sorted and no spaces.</li>
        <li>Verify the base64url <code>signature</code> over those bytes with the key above.</li>
      </ol>
      <p className="muted">
        A valid signature proves the card is unchanged. Whether a card has been withdrawn is shown on the card page.
      </p>
    </section>
  );
}
