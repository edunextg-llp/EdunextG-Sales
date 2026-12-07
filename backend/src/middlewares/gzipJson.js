import zlib from 'zlib';

// Gzip JSON API responses (built-in zlib, no extra dependency).
// Sales lists and reports are several MB of repetitive JSON and several pages poll them every 8s;
// gzip cuts them to roughly a tenth. Only res.json() is touched: files, Excel and PDF downloads are not.
const MIN_BYTES = 2048;

export function gzipJson(req, res, next) {
    const accepts = String(req.headers['accept-encoding'] || '');
    if (!/\bgzip\b/.test(accepts)) return next();

    const originalJson = res.json.bind(res);
    res.json = (body) => {
        if (res.headersSent || res.getHeader('Content-Encoding')) return originalJson(body);

        let text;
        try {
            text = JSON.stringify(body);
        } catch (_error) {
            return originalJson(body);
        }
        if (text === undefined || Buffer.byteLength(text) < MIN_BYTES) return originalJson(body);

        zlib.gzip(text, { level: 6 }, (error, compressed) => {
            if (res.headersSent) return;
            if (error) {
                res.json = originalJson;
                originalJson(body);
                return;
            }
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Vary', 'Accept-Encoding');
            res.setHeader('Content-Length', compressed.length);
            res.end(compressed);
        });
        return res;
    };
    next();
}

export default gzipJson;
