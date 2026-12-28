import test from 'node:test';
import assert from 'node:assert/strict';
import { geminiVoiceProxy } from '../../server/providers/geminiVoice.js';

/** The handler of a new voice server. */
function voiceServer() {
  let handle;
  geminiVoiceProxy().configureServer({
    middlewares: {
      use: (_path, handler) => {
        handle = handler;
      },
    },
  });
  return handle;
}

/** Send a command to the voice server and return its answer. */
async function say(prompt, handle = voiceServer()) {
  const req = Object.assign(
    (async function* () {
      yield Buffer.from(JSON.stringify({ prompt }));
    })(),
    { method: 'POST' },
  );
  const res = {
    setHeader() {},
    end(body) {
      this.body = JSON.parse(body);
    },
  };
  await handle(req, res);
  return { status: res.statusCode, ...res.body };
}

/** The language model never answers. Returns the mock, which counts the requests. */
function withBusyModel(t) {
  const { GEMINI_API_KEY: key } = process.env;
  t.after(() => {
    if (key === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = key;
  });
  t.mock.method(console, 'warn', () => {});
  return t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('busy');
  }).mock;
}

test('without the language model the voice still works', async (t) => {
  withBusyModel(t);
  for (const value of ['a key', '']) {
    process.env.GEMINI_API_KEY = value;
    const question = 'How many satellites does India have?';
    const answer = await say(question);
    assert.equal(answer.status, 200);
    assert.equal(answer.action, 'ask_argus');
    assert.deepEqual(answer.args, { question });
    assert.deepEqual((await say('Scan Delhi')).args, {
      question: 'Satellites over delhi',
    });
  }
});

test('after 100 commands in an hour the voice works without the language model', async (t) => {
  const requests = withBusyModel(t);
  process.env.GEMINI_API_KEY = 'a key';
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const handle = voiceServer();
  const requestsFor = async (prompt) => {
    const before = requests.callCount();
    assert.equal((await say(prompt, handle)).action, 'ask_argus');
    return requests.callCount() - before;
  };
  for (let command = 0; command < 100; command++)
    assert.ok((await requestsFor('How many satellites?')) > 0);
  assert.equal(await requestsFor('How many satellites?'), 0);
  t.mock.timers.tick(3_600_000);
  assert.ok((await requestsFor('How many satellites?')) > 0);
});
