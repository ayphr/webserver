import { json } from '../../lib/http';

export class AppError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'invalid request') {
    super(400, message);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'unauthorized') {
    super(401, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'forbidden') {
    super(403, message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'not found') {
    super(404, message);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'conflict') {
    super(409, message);
  }
}

export function toErrorResponse(error: unknown, fallback = 'internal server error'): Response {
  if (error instanceof AppError) {
    return json({ error: error.message }, error.statusCode);
  }
  const message = error instanceof Error ? error.message : fallback;
  const status = message.endsWith('not found') ? 404 : 400;
  return json({ error: message }, status);
}
