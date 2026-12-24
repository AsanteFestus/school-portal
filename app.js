// cPanel's "Setup Node.js App" looks for app.js by default; it simply loads the real server.
// Under cPanel (Passenger) the server starts itself. Running "node app.js" by hand also starts it.
if (require.main === module) process.env.PORTAL_START = '1';
module.exports = require('./server.js');
