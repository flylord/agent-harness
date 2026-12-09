import http from 'node:http';
import { readFileSync, appendFileSync } from 'node:fs';
const page = readFileSync(new URL('./probe.html', import.meta.url));
http.createServer((req, res) => {
  if (req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const data = JSON.parse(body);
      data.headers = req.headers;
      appendFileSync(new URL('./results.jsonl', import.meta.url), JSON.stringify(data) + '\n');
      res.end('ok');
    });
    return;
  }
  res.setHeader('content-type', 'text/html');
  res.end(page);
}).listen(8765, '127.0.0.1');
