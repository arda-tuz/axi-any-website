import { AxiError } from "axi-sdk-js";

/**
 * Every failure the CLI reports carries one of these codes.
 * VALIDATION_ERROR exits 2 (usage); everything else exits 1.
 */
export type ErrorCode = "VALIDATION_ERROR" | "NOT_FOUND" | "BAD_INPUT" | "IO_ERROR";

export function fail(code: ErrorCode, message: string, help: string[] = []): never {
  throw new AxiError(message, code, help);
}

export function usage(message: string, help: string[] = []): never {
  throw new AxiError(message, "VALIDATION_ERROR", help);
}

export function isAxiError(error: unknown): error is AxiError {
  return error instanceof AxiError;
}
