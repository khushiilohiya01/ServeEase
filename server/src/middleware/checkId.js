// For router.param('id'), so it runs for every path with an :id.
// MySQL would read '5abc' as 5, so only whole numbers are allowed.
export function checkId(notFound) {
  return (req, res, next, id) => {
    if (!/^[1-9]\d*$/.test(id)) throw notFound();
    next();
  };
}
