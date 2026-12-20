// Vercel Serverless Function: /api/session — see lib/auth.js
module.exports = require('../lib/auth').vercel('session');
