import { z } from "zod";

/** Full GitHub commit IDs only; branches, tags and abbreviated SHAs are not pins. */
export const githubCommitShaSchema = z
  .string()
  .regex(/^[a-f0-9]{40}$/i)
  .transform((sha) => sha.toLowerCase());
