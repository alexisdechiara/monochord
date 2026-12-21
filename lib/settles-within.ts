/**
 * True when `promise` settles (either way) before `ms`, false when it is
 * still running then. Never rejects: await the promise itself for its
 * value or its error.
 *
 * For "wait a little for the new answer, else show the one we have":
 * the promise carries on in the background, and its later rejection
 * counts as handled.
 *
 * Pure, unit-tested.
 */
export function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    const settled = () => {
      clearTimeout(timer);
      resolve(true);
    };
    promise.then(settled, settled);
  });
}
