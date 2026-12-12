import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root = 'web';
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript' };
http.createServer((req, res) => {
  let f = path.join(root, req.url === '/' ? 'index.html' : req.url);
  fs.readFile(f, (e, d) => {
    if (e) { res.statusCode = 404; res.end('not found'); return; }
    res.setHeader('Content-Type', types[path.extname(f)] || 'text/plain');
    res.end(d);
  });
}).listen(8080, () => console.log('http://localhost:8080'));
