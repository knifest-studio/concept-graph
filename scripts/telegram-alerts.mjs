// Connects the site's problem alerts (cloud/alerts.mjs) to the owner's Telegram bot:
//   node scripts/telegram-alerts.mjs https://your-site.example
// Asks for the bot token without showing it, learns the chat from the Start you press, stores both as Worker secrets
// and has the site send a test message. The token goes only to Telegram, to Wrangler and to that site.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// TELEGRAM_API names a stand-in (scripts/fake-telegram.mjs): then nothing is stored on the site.
const standIn = Boolean(process.env.TELEGRAM_API), api = (process.env.TELEGRAM_API || 'https://api.telegram.org').replace(/\/+$/, '');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// One typed or pasted line, not echoed.
export function askHidden(question, input = process.stdin, output = process.stdout) {
  return new Promise((resolve, reject) => {
    output.write(question);
    if (!input.isTTY) {
      let text = '';
      input.setEncoding('utf8').on('data', part => { text += part; }).on('end', () => resolve(text.trim()));
      return;
    }
    let text = '';
    const done = result => { input.setRawMode(false); input.pause(); input.off('data', read); output.write('\n'); result(); };
    const read = part => {
      for (const char of String(part)) {
        if (char === '\u0003') return done(() => reject(new Error('Cancelled.')));
        if (char === '\r' || char === '\n') return done(() => resolve(text.trim()));
        if (char === '\u007f' || char === '\b') text = text.slice(0, -1);
        else if (char >= ' ') text += char;
      }
    };
    input.setRawMode(true); input.resume(); input.on('data', read);
  });
}

export async function telegram(token, method, body, fetcher = fetch) {
  const response = await fetcher(`${api}/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(40000) });
  const answer = await response.json().catch(() => null);
  if (!answer?.ok) throw new Error(`Telegram refused ${method}: ${answer?.description || response.status}`);
  return answer.result;
}

// The private chat that sent "/start <code>": only the person holding this terminal knows the code.
export const startChat = (updates, code) => updates.find(update => update.message?.chat?.type === 'private' && update.message.text?.trim() === `/start ${code}`)?.message.chat.id;

export async function waitForStart(token, code, { minutes = 5, fetcher = fetch, wait = 25 } = {}) {
  const until = Date.now() + minutes * 60000;
  let offset = 0;
  while (Date.now() < until) {
    const updates = await telegram(token, 'getUpdates', { offset, timeout: wait, allowed_updates: ['message'] }, fetcher);
    const chat = startChat(updates, code);
    if (chat !== undefined) {
      // Marks what was read, so the bot's queue is empty for whatever reads it next.
      await telegram(token, 'getUpdates', { offset: updates.at(-1).update_id + 1, timeout: 0 }, fetcher).catch(() => {});
      return chat;
    }
    if (updates.length) offset = updates.at(-1).update_id + 1;
    else if (!wait) await sleep(1000);
  }
  throw new Error('Nobody pressed Start in time. Run the command again.');
}

function storeSecrets(secrets) {
  const wrangler = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url)), config = fileURLToPath(new URL('../cloud/wrangler.jsonc', import.meta.url));
  return new Promise((resolve, reject) => {
    // The values travel on standard input, never on the command line.
    const child = spawn(process.execPath, [wrangler, 'secret', 'bulk', '-c', config], { stdio: ['pipe', 'inherit', 'inherit'] });
    child.on('error', reject).on('exit', code => code ? reject(new Error(`Wrangler could not store the secrets (exit ${code}).`)) : resolve());
    child.stdin.end(JSON.stringify(secrets));
  });
}

async function siteTest(site, token) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const response = await fetch(new URL('/api/alerts/test', site), { method: 'POST', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (response?.ok && (await response.json().catch(() => null))?.sent) return true;
    await sleep(5000); // a new secret takes a moment to reach the site
  }
  return false;
}

async function main() {
  const site = process.argv[2];
  if (site && !/^https?:\/\//.test(site)) throw new Error('Give the site address, for example https://your-site.example');
  console.log('1. In Telegram open @BotFather, send /newbot and follow it. It answers with a token.');
  const token = await askHidden('2. Paste the token here (it is not shown) and press Enter: ');
  if (!/^\d+:[\w-]{20,}$/.test(token)) throw new Error('That does not look like a bot token (digits, a colon, then letters).');
  const bot = await telegram(token, 'getMe'), code = randomBytes(12).toString('hex'), link = `https://t.me/${bot.username}?start=${code}`;
  console.log(`3. Open this link and press Start:\n   ${link}`);
  if (process.platform === 'darwin' && !standIn) spawn('open', [link], { stdio: 'ignore' }).on('error', () => {});
  const chat = await waitForStart(token, code, { wait: standIn ? 0 : 25 });
  if (standIn) { console.log(`   Start received from chat ${chat}. A stand-in is in use, so nothing was stored.`); return; }
  console.log('   Start received. Storing the secrets on the site…');
  await storeSecrets({ TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: String(chat) });
  if (!site) { await telegram(token, 'sendMessage', { chat_id: chat, text: '✅ Concept Graph · bot connected' }); console.log('Done. The bot wrote to you; the site was not asked to (no address given).'); return; }
  console.log(await siteTest(site, token) ? 'Done. The site sent a test message to your Telegram.' : 'The secrets are stored, but the site did not send its test message. Check that the latest Worker is deployed, then run this again.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch(cause => { console.error(cause.message); process.exitCode = 1; });
