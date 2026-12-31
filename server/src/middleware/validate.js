import { ApiError } from '../catalogue.js';

// Checks one part of the request: 'query', 'body' or 'params'.
// Controllers read the checked values from req.valid, never from the request itself.
export function validate(part, schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req[part]);
    if (!result.success) {
      const errors = listErrors(result.error.issues);
      throw new ApiError(Object.values(errors)[0], 400, errors);
    }
    req.valid = { ...req.valid, [part]: result.data };
    next();
  };
}

// The first problem with each field, as { field: message }
function listErrors(issues) {
  const errors = {};
  for (const issue of issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) errors[key] = `Unknown field: ${key}`;
    } else {
      errors[issue.path.join('.') || 'request'] ??= issue.message;
    }
  }
  return errors;
}
