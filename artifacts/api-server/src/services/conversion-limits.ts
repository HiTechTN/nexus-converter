/**
 * Limits for media conversions.
 *
 * A slow link must not run forever, and many users must not start
 * an unlimited number of downloads and conversions at once. Two
 * settings guard both:
 *
 * - CONVERSION_TIMEOUT_SECONDS (default 600): one conversion stops
 *   after this delay. The task gets an AbortSignal so it can stop
 *   its child process. The slot is freed even if the task ignores
 *   the signal.
 * - MAX_CONCURRENT_CONVERSIONS (default 2): this many conversions
 *   run at the same time. The others wait in line, in order.
 *
 * Jobs already have a "queued" status, so a waiting job shows as
 * queued until its turn comes.
 */

/** Thrown when a conversion passes its time limit. */
export class ConversionTimeoutError extends Error {
  readonly timeoutSeconds: number;

  constructor(timeoutSeconds: number) {
    super(
      `Délai de conversion dépassé (${timeoutSeconds} s) : téléchargement ou conversion arrêté.`
    );
    this.name = "ConversionTimeoutError";
    this.timeoutSeconds = timeoutSeconds;
  }
}

export interface ConversionLimits {
  timeoutSeconds: number;
  maxConcurrent: number;
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Read the two limits from the environment. Bad values use the defaults. */
export function readConversionLimits(
  env: NodeJS.ProcessEnv = process.env
): ConversionLimits {
  return {
    timeoutSeconds: positiveInt(env.CONVERSION_TIMEOUT_SECONDS, 600),
    maxConcurrent: positiveInt(env.MAX_CONCURRENT_CONVERSIONS, 2),
  };
}

export const conversionLimits: ConversionLimits = readConversionLimits();

let running = 0;
const waiting: Array<() => void> = [];

export function getRunningConversionCount(): number {
  return running;
}

export function getWaitingConversionCount(): number {
  return waiting.length;
}

async function acquire(maxConcurrent: number): Promise<void> {
  if (running < maxConcurrent) {
    running += 1;
    return;
  }
  await new Promise<void>((resolve) => {
    waiting.push(resolve);
  });
  // release() handed its slot to us: the running count already includes us.
}

function release(): void {
  const next = waiting.shift();
  if (next) {
    next();
  } else {
    running -= 1;
  }
}

/**
 * Run one conversion task under the limits.
 *
 * Waits for a free slot, then starts the time limit. On timeout the
 * signal fires and the returned promise rejects with
 * ConversionTimeoutError, even when the task ignores the signal.
 * The slot frees in all cases.
 */
export async function runConversionLimited<T>(
  task: (signal: AbortSignal) => Promise<T>,
  limits: ConversionLimits = conversionLimits
): Promise<T> {
  await acquire(limits.maxConcurrent);

  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ConversionTimeoutError(limits.timeoutSeconds));
    }, limits.timeoutSeconds * 1000);
  });

  try {
    return await Promise.race([task(controller.signal), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
    release();
  }
}
