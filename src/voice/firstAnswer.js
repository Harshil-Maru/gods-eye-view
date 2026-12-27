/**
 * Asks several language models for one answer without waiting long for a busy one.
 *
 * Pure logic: no Cesium, DOM or Node imports (the server imports this module).
 * @module voice/firstAnswer
 */

/**
 * The first good answer. The next model is asked as soon as one fails, and also when
 * the others have not answered after `headStartMs`. The slower ones are then stopped.
 *
 * @template T
 * @param {string[]} models In the order of preference
 * @param {(model: string, signal: AbortSignal) => Promise<T>} ask
 * @param {{headStartMs?: number, limitMs?: number}} [times]
 * @returns {Promise<{model: string, answer: T}>} Rejects with the last error if every model
 *   failed, or when `limitMs` is over
 */
export function firstAnswer(
  models,
  ask,
  { headStartMs = 3000, limitMs = 12000 } = {},
) {
  const stop = new AbortController();
  return new Promise((resolve, reject) => {
    let started = 0;
    let failed = 0;
    let headStart;

    const finish = (settle, value) => {
      clearTimeout(limit);
      clearTimeout(headStart);
      settle(value);
      stop.abort();
    };
    const limit = setTimeout(
      () =>
        finish(
          reject,
          new Error(`No model answered within ${limitMs / 1000} seconds.`),
        ),
      limitMs,
    );

    const askNext = () => {
      clearTimeout(headStart);
      if (started === models.length || stop.signal.aborted) return;
      const model = models[started++];
      headStart = setTimeout(askNext, headStartMs);
      Promise.resolve()
        .then(() => ask(model, stop.signal))
        .then(
          (answer) => finish(resolve, { model, answer }),
          (error) => {
            failed += 1;
            if (failed === models.length) finish(reject, error);
            else askNext();
          },
        );
    };
    askNext();
  });
}
