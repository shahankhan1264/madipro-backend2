// Removes keys like "$gt" or "a.b" from the request, so nobody can sneak MongoDB operators into a query
// (for example  ?search[$ne]=x  or  { "email": { "$gt": "" } } ).
const clean = (obj) => {
  if (!obj || typeof obj !== "object") return;
  for (const key of Object.keys(obj)) {
    if (key.startsWith("$") || key.includes(".")) delete obj[key];
    else clean(obj[key]);
  }
};

module.exports = (req, res, next) => {
  clean(req.body);
  clean(req.params);
  try {
    clean(req.query);
  } catch {
    /* some Express versions make req.query read-only */
  }
  next();
};