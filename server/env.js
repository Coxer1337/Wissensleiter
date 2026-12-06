// Muss als erstes importiert werden: lädt .env aus dem Projektordner,
// damit alle anderen Module process.env schon gefüllt vorfinden.
import { config } from 'dotenv';
import { ENV_FILE } from './paths.js';

// quiet: true unterdrückt die Werbezeile von dotenv in der Konsole.
config({ path: ENV_FILE, quiet: true });
