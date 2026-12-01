import { app } from './app.ts';
import { hosted } from './backend.ts';
import { maySign } from './domain/credential.ts';
import { keyFromEnv } from './keys.ts';
import { scribeConfigured } from './scribe.ts';

const PORT = Number(process.env.PORT ?? 8787);

app.listen(PORT, () => {
  console.log(`HunarPass on http://localhost:${PORT}`);
  console.log(hosted ? 'Storage: Supabase' : 'Storage: local files in .data');
  console.log(maySign(hosted, keyFromEnv) ? 'Card signing: on' : 'Card signing: off (shared database, no SIGNING_KEY_PEM)');
  console.log(scribeConfigured() ? 'Spoken-code check: on (ElevenLabs Scribe)' : 'Spoken-code check: off (no ELEVENLABS_API_KEY)');
});
