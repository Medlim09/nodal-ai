// Netlify Function: /api/login — see lib/auth.js
exports.handler = require('../../lib/auth').netlify('login');
