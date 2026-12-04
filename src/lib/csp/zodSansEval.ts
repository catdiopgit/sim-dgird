import { config } from 'zod';

// Zod teste sinon « Function('') » pour compiler ses schémas, ce que refuse la
// CSP du SIM (script-src 'self', sans 'unsafe-eval'). Importé en tout premier
// dans main.tsx : des schémas sont créés dès le chargement des modules.
config({ jitless: true });
