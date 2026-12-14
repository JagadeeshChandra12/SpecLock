export class SpecLockError extends Error {
  public readonly code: string;
  public readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.name = "SpecLockError";
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export function mapDatabaseError(err: unknown): SpecLockError {
  if (err instanceof SpecLockError) {
    return err;
  }

  const rawMessage =
    typeof err === "object" && err !== null && "message" in err
      ? String((err as { message: unknown }).message)
      : String(err);

  const match = rawMessage.match(/^([A-Z_]+):\s*(.+)$/);
  if (match) {
    const [, code, cleanMessage] = match;
    switch (code) {
      case "ORDER_NOT_FOUND":
      case "REVISION_NOT_FOUND":
        return new SpecLockError(code, cleanMessage, 404);
      case "INVALID_TOKEN":
      case "STALE_TOKEN":
        return new SpecLockError(code, cleanMessage, 403);
      case "PRODUCTION_BLOCKED":
      case "ALREADY_IN_PRODUCTION":
      case "STALE_REVISION":
      case "REVISION_NOT_PENDING":
      case "NO_PENDING_PROPOSAL":
      case "REVISION_IMMUTABLE":
      case "INVALID_REVISION_TRANSITION":
        return new SpecLockError(code, cleanMessage, 409);
      case "NO_CHANGES_DETECTED":
      case "VALIDATION_ERROR":
        return new SpecLockError(code, cleanMessage, 400);
      default:
        return new SpecLockError(code, cleanMessage, 400);
    }
  }

  return new SpecLockError(
    "DATABASE_ERROR",
    rawMessage || "Database operation failed",
    500
  );
}
