import { localStore } from './store.ts';
import { supabaseConfigured, supabaseStore } from './supabase.ts';

// Supabase when its keys are set, otherwise a JSON file in .data.
export const hosted = supabaseConfigured();
export const store = hosted ? supabaseStore : localStore;
