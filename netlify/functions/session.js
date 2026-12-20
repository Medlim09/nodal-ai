// Netlify Function: /api/session — see lib/auth.js
exports.handler = require('../../lib/auth').netlify('session');
