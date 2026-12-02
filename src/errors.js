/**
 * Domain & HTTP error hierarchy mapped uniformly by Express error middleware.
 */
export class AppError extends Error {
  constructor(message, { statusCode = 500, code = 'INTERNAL_ERROR' } = {}) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class ValidationError extends AppError {
  constructor(message, code = 'VALIDATION_ERROR') {
    super(message, { statusCode: 400, code });
  }
}

export class NotFoundError extends AppError {
  constructor(message, code = 'NOT_FOUND') {
    super(message, { statusCode: 404, code });
  }
}

export class ApprovalRequiredError extends AppError {
  constructor(actionLabel = 'exporting') {
    super(`Teacher approval is required before ${actionLabel}.`, {
      statusCode: 400,
      code: 'APPROVAL_REQUIRED',
    });
  }
}

export class GeminiKeyError extends AppError {
  constructor(message) {
    super(message, { statusCode: 400, code: 'GEMINI_KEY_REQUIRED' });
  }
}

export class WorkspaceAuthError extends AppError {
  constructor(message, code = 'WORKSPACE_AUTH_ERROR') {
    super(message, { statusCode: 400, code });
  }
}

export class ForbiddenError extends AppError {
  constructor(message, code = 'FORBIDDEN') {
    super(message, { statusCode: 403, code });
  }
}

export function assertFound(entity, label) {
  if (!entity) {
    throw new NotFoundError(`${label} not found.`);
  }
  return entity;
}
