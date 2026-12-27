import test from 'node:test';
import assert from 'node:assert/strict';
import { firstAnswer } from './firstAnswer.js';

const times = { headStartMs: 20, limitMs: 200 };

test('the first model answers alone if it is quick', async () => {
  const asked = [];
  const result = await firstAnswer(
    ['a', 'b'],
    async (model) => {
      asked.push(model);
      return `from ${model}`;
    },
    times,
  );
  assert.deepEqual(result, { model: 'a', answer: 'from a' });
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(asked, ['a']);
});

test('a busy model does not hold up the others, and is stopped', async () => {
  let stopped = false;
  const started = Date.now();
  const { model } = await firstAnswer(
    ['busy', 'free'],
    (name, signal) =>
      name === 'free'
        ? Promise.resolve('answer')
        : new Promise(() => {
            signal.addEventListener('abort', () => {
              stopped = true;
            });
          }),
    times,
  );
  assert.equal(model, 'free');
  assert.ok(Date.now() - started < 150);
  assert.ok(stopped);
});

test('after an error the next model is asked at once', async () => {
  const started = Date.now();
  const { model } = await firstAnswer(
    ['a', 'b', 'c'],
    async (name) => {
      if (name !== 'c') throw new Error('quota');
      return 'answer';
    },
    { headStartMs: 5000, limitMs: 9000 },
  );
  assert.equal(model, 'c');
  assert.ok(Date.now() - started < 1000);
});

test('it ends when every model failed, or when the time is over', async () => {
  await assert.rejects(
    firstAnswer(
      ['a', 'b'],
      async (name) => {
        throw new Error(`${name} failed`);
      },
      times,
    ),
    /b failed/,
  );
  await assert.rejects(
    firstAnswer(['a', 'b'], () => new Promise(() => {}), times),
    /within 0.2 seconds/,
  );
});
