// The original's vendor error family (spec 05): the tools react by kind, and
// every kind becomes a line the model reads instead of an exception that ends
// the run.

export class NoDataError extends Error {}
// Prices that stop well before the date asked for: a suspended or delisted stock.
export class StaleDataError extends NoDataError {}
export class UnavailableError extends Error {}
export class NotConfiguredError extends Error {}

export function sentinel(tool, error) {
  if (error instanceof NoDataError) {
    return `NO_DATA_AVAILABLE: ${error.message}. Do not estimate or fabricate values; report that the data is unavailable.`;
  }
  if (error instanceof NotConfiguredError) {
    return `DATA_UNAVAILABLE: ${tool} is not configured (${error.message}). Proceed without it; do not fabricate values.`;
  }
  return `DATA_UNAVAILABLE: ${tool} could not be served right now (${error.message}). This says nothing about the company; report the data as unavailable and do not estimate or fabricate values.`;
}

// A tool body whose failures reach the model as a sentinel.
export const guarded = (tool, fn) => async (...args) => {
  try {
    return await fn(...args);
  } catch (error) {
    return sentinel(tool, error);
  }
};
