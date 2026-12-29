// Starts the whole system as one website: the screens and the API. Build first: npm run build
process.env.NODE_ENV ??= 'production';
require('./backend/dist/src/main.js');
