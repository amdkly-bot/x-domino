import { createServer } from 'node:http';
import { localDatabase } from './scripts/local-database.mjs';
import { localAssets } from './scripts/local-assets.mjs';
import './build.mjs';

const { default: worker } = await import('./dist/server/index.js');
const { env } = localDatabase();
env.ASSETS = localAssets;
const port = Number(process.argv[2]) || 8772;
const origin = 'http://localhost:' + port;

createServer(async (request, response) => {
  try {
    const parts = [];
    for await (const part of request) parts.push(part);
    const body = parts.length ? Buffer.concat(parts) : undefined;
    const loopback = 'http://127.0.0.1:' + port;
    const requestOrigin = request.headers.host === '127.0.0.1:' + port ? loopback : origin;
    const result = await worker.fetch(new Request(requestOrigin + request.url, {
      method: request.method, headers: request.headers, body
    }), env);
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
}).listen(port, '127.0.0.1', () => console.log(origin));
