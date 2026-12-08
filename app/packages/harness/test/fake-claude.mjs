import { spawn } from 'node:child_process';

const mode = process.env.FAKE_MODE ?? 'ok';
const sessionId = 'fake-session-0001';
const out = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);
const init = { type: 'system', subtype: 'init', session_id: sessionId, model: 'fake', permissionMode: 'default' };
const assistant = {
  type: 'assistant',
  message: { role: 'assistant', content: [{ type: 'text', text: 'OK' }] },
  session_id: sessionId,
};

if (mode === 'ok') {
  out(init);
  out(assistant);
  out({ type: 'result', subtype: 'success', is_error: false, result: 'OK', total_cost_usd: 0.01, session_id: sessionId });
  process.exit(0);
}

if (mode === 'error') {
  out(init);
  out({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['boom'], session_id: sessionId });
  process.exit(1);
}

if (mode === 'limit') {
  out(init);
  out({
    type: 'rate_limit_event',
    rate_limit_info: { status: 'rejected', resetsAt: 1796786400, rateLimitType: 'five_hour' },
    session_id: sessionId,
  });
  out({ type: 'result', subtype: 'success', is_error: true, result: 'limit reached', session_id: sessionId });
  process.exit(1);
}

if (mode === 'hang') {
  const grandchild = spawn('sleep', ['600'], { stdio: 'inherit' });
  process.stderr.write(`GRANDCHILD ${grandchild.pid}\n`);
  process.stderr.write(`SELF ${process.pid}\n`);
  out(init);
  setInterval(() => {}, 1000);
}

if (mode === 'stubborn') {
  process.on('SIGTERM', () => {});
  out(init);
  setInterval(() => {}, 1000);
}

if (mode === 'lingering') {
  const keeper = spawn('sleep', ['2'], { stdio: 'inherit', detached: true });
  keeper.unref();
  out(init);
  out({ type: 'result', subtype: 'success', is_error: false, result: 'OK', session_id: sessionId });
  setTimeout(() => process.exit(0), 50);
}
