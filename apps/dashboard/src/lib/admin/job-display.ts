import type { JobState } from "@nexum/contracts";
import type { Tone } from "@/components/admin/primitives";

/**
 * Display rules for the job list.
 *
 * Pure and outside the route module: `page.tsx` reaches server-only session code,
 * so anything beside it cannot be unit-tested from jsdom.
 */

/**
 * DEAD is `danger` and RETRYING only `warning`, because they need different
 * reactions: a retrying job may still succeed on its own, a dead one never will
 * — nothing drains it again without an operator.
 */
export const JOB_STATE_TONE: Readonly<Record<JobState, Tone>> = {
  PENDING: "neutral",
  RETRYING: "warning",
  DEAD: "danger",
  PROCESSED: "positive",
};

/** Only a job that can still do useful work is worth offering a retry for. */
export function canRetryJob(state: JobState): boolean {
  return state === "DEAD" || state === "RETRYING";
}

/**
 * Whether a topic's backlog warrants attention.
 *
 * An UNROUTED topic is always worth attention regardless of counts: every
 * message it receives burns its retry budget and dead-letters while the producer
 * looks like it worked.
 */
export function topicNeedsAttention(summary: {
  dead: number;
  retrying: number;
  unrouted: boolean;
}): boolean {
  return summary.unrouted || summary.dead > 0 || summary.retrying > 0;
}
