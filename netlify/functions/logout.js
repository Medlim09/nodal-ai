// Netlify Function: /api/logout — see lib/auth.js
exports.handler = require('../../lib/auth').netlify('logout');
