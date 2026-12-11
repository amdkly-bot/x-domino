import {readFile} from 'node:fs/promises';

const publicDir = new URL('../dist/public/', import.meta.url);

export const localAssets = {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (!/^\/(?:assets\/[\w.-]+\.[a-f0-9]{20}\.[a-z0-9]+|app[\w.-]+|sw\.js)$/.test(path)) {
      return new Response(null, {status:404});
    }
    let body;
    try { body = await readFile(new URL(path.slice(1), publicDir)); }
    catch (error) {
      if (error.code === 'ENOENT') return new Response(null, {status:404});
      throw error;
    }
    const headers = {'Content-Length': String(body.length), 'Accept-Ranges': 'bytes'};
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '');
    if (request.method === 'GET' && range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, body.length - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
      if (start > end) return new Response(null, {status:416, headers:{'Content-Range': `bytes */${body.length}`}});
      headers['Content-Range'] = `bytes ${start}-${end}/${body.length}`;
      headers['Content-Length'] = String(end - start + 1);
      return new Response(body.subarray(start, end + 1), {status:206, headers});
    }
    return new Response(request.method === 'HEAD' ? null : body, {headers});
  }
};
