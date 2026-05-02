const http = require('http');

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Test server running!\n');
});

const PORT = 3004;
server.listen(PORT, () => {
  console.log(`Test Server running on http://localhost:${PORT}`);
});
