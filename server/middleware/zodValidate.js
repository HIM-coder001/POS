function formatIssues(error) {
  const issues = (error.issues || error.errors || []).map((issue) => ({
    path: Array.isArray(issue.path) ? issue.path.join('.') : String(issue.path || ''),
    message: issue.message,
  }));
  const message = issues[0]?.message || 'Validation failed';
  return { message, code: 'VALIDATION_ERROR', details: issues };
}

function sendValidationError(res, error) {
  return res.status(422).json(formatIssues(error));
}

const validateBody = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) return sendValidationError(res, result.error);
  req.body = result.data;
  return next();
};

const validateParams = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.params ?? {});
  if (!result.success) return sendValidationError(res, result.error);
  for (const key of Object.keys(req.params)) delete req.params[key];
  Object.assign(req.params, result.data);
  return next();
};

const validateQuery = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.query ?? {});
  if (!result.success) return sendValidationError(res, result.error);
  for (const key of Object.keys(req.query)) delete req.query[key];
  Object.assign(req.query, result.data);
  return next();
};

module.exports = { validateBody, validateParams, validateQuery };
