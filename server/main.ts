import { app } from './app.ts';
import { diagnoseConfigured, MODEL } from './diagnose.ts';

const PORT = Number(process.env.PORT ?? 8790);

app.listen(PORT, () => {
  console.log(`HunarGo on http://localhost:${PORT}`);
  console.log('Storage: local files in .data');
  console.log(diagnoseConfigured() ? `Photo diagnosis: on (${MODEL})` : 'Photo diagnosis: off (no GEMINI_API_KEY); customers pick from the list');
});
