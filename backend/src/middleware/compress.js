import zlib from 'zlib';

const MIN_COMPRESS_BYTES = 1024;

/**
 * Zero-dependency HTTP response compression middleware (gzip / deflate).
 * Uses synchronous zlib for small/medium JSON payloads to avoid async header races.
 */
export function compressResponse(req, res, next) {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const useGzip = /\bgzip\b/i.test(acceptEncoding);
  const useDeflate = !useGzip && /\bdeflate\b/i.test(acceptEncoding);

  if (!useGzip && !useDeflate) return next();

  const origJson = res.json.bind(res);
  res.json = (body) => {
    if (body === undefined || res.headersSent) {
      return origJson(body);
    }

    let payload;
    try {
      payload = JSON.stringify(body);
    } catch {
      return origJson(body);
    }

    if (typeof payload !== 'string' || Buffer.byteLength(payload) < MIN_COMPRESS_BYTES) {
      return origJson(body);
    }

    try {
      const buf = Buffer.from(payload, 'utf8');
      const compressed = useGzip ? zlib.gzipSync(buf) : zlib.deflateSync(buf);
      const encoding = useGzip ? 'gzip' : 'deflate';
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(compressed.length));
      return res.end(compressed);
    } catch {
      return origJson(body);
    }
  };

  next();
}
