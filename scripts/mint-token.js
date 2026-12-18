// node scripts/mint-token.js <name> <volunteer|coordinator> [hours]   (needs AUTH_SECRET; prints a demo token)
import { mint } from '../src/auth.js';
const [sub, role, hours] = process.argv.slice(2);
if (!process.env.AUTH_SECRET || !sub || !role) { console.error('usage: AUTH_SECRET=... node scripts/mint-token.js <name> <volunteer|coordinator> [hours]'); process.exit(1); }
console.log(mint({ sub, role, drive: process.env.DRIVE_ID || 'kurnool-2026', hours: Number(hours) || 12 }, process.env.AUTH_SECRET));
