#!/usr/bin/env node
// Create a subscriber access code. Run locally with the same secret as production:
//   NODAL_AUTH_SECRET=... node scripts/make-code.js jane@example.com premium 30
// Args: email, tier (basic|premium), days valid (default 31)
const { makeCode } = require('../lib/auth');
const [email, tier = 'basic', days = '31'] = process.argv.slice(2);
if (!email || !email.includes('@') || !['basic', 'premium'].includes(tier)) {
  console.error('Usage: NODAL_AUTH_SECRET=... node scripts/make-code.js <email> <basic|premium> [days]');
  process.exit(1);
}
const expiry = new Date(Date.now() + Number(days) * 864e5);
console.log(makeCode(email, tier, expiry));
console.log(`Valid for ${email} (${tier}) through ${expiry.toISOString().slice(0, 10)} UTC`);
