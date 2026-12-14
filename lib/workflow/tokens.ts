import { createHash, randomBytes } from "node:crypto";

/**
 * Generates a 256-bit cryptographically random URL-safe customer approval token.
 */
export function generateApprovalToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Computes the SHA-256 hex digest stored in PostgreSQL (raw bearer token is never persisted).
 */
export function hashApprovalToken(rawToken: string): string {
  return createHash("sha256").update(rawToken.trim()).digest("hex");
}
