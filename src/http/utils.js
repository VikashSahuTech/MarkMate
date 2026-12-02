/**
 * Wraps an async Express route handler so rejections forward cleanly to error middleware.
 */
export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

export function getBearerToken(req) {
  return req.headers.authorization?.replace(/^Bearer\s+/i, '').trim() || '';
}

export function maskSecret(val) {
  if (!val || val.length < 6) return val ? '***' : '';
  return `...${val.slice(-4)}`;
}
