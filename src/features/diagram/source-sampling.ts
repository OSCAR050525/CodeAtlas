/**
 * Unique candidates after selection/reference following, excluding listed-only
 * files. candidate = scheduled + notAttempted; scheduled = readSuccess + failed.
 * Raw + Blob for one file is one scheduled read, not two. Excerpts are a subset
 * of successful reads; reference-only successes never inflate excerptCount.
 */
export interface SourceSamplingStats {
  candidateCount: number;
  scheduledCount: number;
  readSuccessCount: number;
  excerptCount: number;
  failedCount: number;
  notAttemptedCount: number;
  fallbackAttemptCount: number;
  fallbackSuccessCount: number;
  /** Deadline reached or insufficient time remains to reserve a Blob window. */
  budgetExhausted: boolean;
}

export type SourceReadFailureCode =
  | "HTTP_ERROR"
  | "EMPTY_BODY"
  | "FILE_TOO_LARGE"
  | "BINARY_CONTENT"
  | "HASH_MISMATCH"
  | "INVALID_UTF8"
  | "INVALID_BLOB"
  | "NETWORK_ERROR"
  | "REQUEST_TIMEOUT"
  | "BUDGET_EXHAUSTED"
  | "MISSING_BLOB"
  | "INVALID_BLOB_SHA";

export interface SourceReadAttempt {
  stage: "raw" | "blob";
  outcome: "success" | "failed";
  elapsedMs: number;
  errorCode?: SourceReadFailureCode;
  httpStatus?: number;
  /** Only allowlisted transport codes; never arbitrary upstream messages. */
  networkCode?: string;
}

export interface SourceSamplingFile {
  path: string;
  outcome: "read" | "failed" | "not_attempted";
  attempts: SourceReadAttempt[];
  elapsedMs: number;
  fallbackOutcome:
    | "not_needed"
    | "succeeded"
    | "failed"
    | "budget_exhausted"
    | "limit_reached";
  notAttemptedReason?:
    | "budget_exhausted"
    | "read_limit"
    | "missing_blob"
    | "invalid_blob"
    | "file_too_large";
}

export interface SourceSamplingReport {
  stats: SourceSamplingStats;
  files: SourceSamplingFile[];
}
