// Local Telegram Bot API stand-in; no requests leave this machine.
// node scripts/fake-telegram.mjs (port 8793; PORT overrides). Any token works. Every message sent is printed.
// POST /press-start {"text":"/start <code>"} plays the person pressing Start, for scripts/telegram-alerts.mjs.
import { createServer } from 'node:http';

const port = Number(process.env.PORT) || 8793, chat = 424242, updates = [];
createServer(async (request, response) => {
  const send = (status, body) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  const parts = []; for await (const part of request) parts.push(part);
  let body = {}; try { body = JSON.parse(Buffer.concat(parts).toString() || '{}'); } catch {}
  const url = new URL(request.url, 'http://localhost'), method = url.pathname.match(/^\/bot[^/]+\/(\w+)$/)?.[1]?.toLowerCase();
  if (url.pathname === '/press-start') {
    updates.push({ update_id: updates.length + 1, message: { message_id: updates.length + 1, text: String(body.text || '/start'), chat: { id: chat, type: 'private' }, from: { id: chat } } });
    return send(200, { ok: true });
  }
  if (method === 'getme') return send(200, { ok: true, result: { id: 1, is_bot: true, username: 'fake_alerts_bot' } });
  if (method === 'getupdates') {
    const offset = Number(body.offset ?? url.searchParams.get('offset')) || 0;
    return send(200, { ok: true, result: updates.filter(update => update.update_id >= offset) });
  }
  if (method === 'sendmessage') {
    if (!body.chat_id || typeof body.text !== 'string' || !body.text) return send(400, { ok: false, error_code: 400, description: 'Bad Request: message text is empty' });
    console.log(`\n--- message to ${body.chat_id} ---\n${body.text}\n---`);
    return send(200, { ok: true, result: { message_id: Date.now(), chat: { id: body.chat_id, type: 'private' }, text: body.text } });
  }
  send(404, { ok: false, error_code: 404, description: 'Not Found' });
}).listen(port, '127.0.0.1', () => console.log(`Fake Telegram listening on http://127.0.0.1:${port}`));
