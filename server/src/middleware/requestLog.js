// One line per request. The query, headers and body are left out, as they can hold private details.
export function requestLog(req, res, next) {
  const { method, path } = req;
  const startedAt = Date.now();
  res.on('finish', () => console.log(`${method} ${path} ${res.statusCode} ${Date.now() - startedAt}ms`));
  next();
}
