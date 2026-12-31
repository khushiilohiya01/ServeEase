// One line per request, with the user id if they are logged in. The query, headers
// and body are left out, as they can hold private details.
export function requestLog(req, res, next) {
  const { method, path } = req;
  const startedAt = Date.now();
  res.on('finish', () => {
    const user = req.userId ? ` user ${req.userId}` : '';
    console.log(`${method} ${path} ${res.statusCode} ${Date.now() - startedAt}ms${user}`);
  });
  next();
}
