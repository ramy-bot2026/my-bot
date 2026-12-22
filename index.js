const express = require('express');
const pino = require('pino');
const fs = require('fs');
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');

const app = express();
app.get('/', (req, res) => res.send('Bot is running'));
app.listen(process.env.PORT || 3000);

const PHONE = (process.env.PHONE_NUMBER || '').replace(/\D/g, '');
let protection = {};
try { protection = JSON.parse(fs.readFileSync('protection.json')); } catch {}
const save = () => fs.writeFileSync('protection.json', JSON.stringify(protection));

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState('session');
  const sock = makeWASocket({ auth: state, logger: pino({ level: 'silent' }), printQRInTerminal: false });
  sock.ev.on('creds.update', saveCreds);

  if (!sock.authState.creds.registered && PHONE) {
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(PHONE);
        console.log('PAIRING CODE:', code);
      } catch (e) { console.log('Pairing error:', e.message); }
    }, 3000);
  }

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'open') console.log('Bot connected');
    if (connection === 'close' && lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut) start();
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg.message || !msg.key.remoteJid?.endsWith('@g.us')) return;
    const jid = msg.key.remoteJid;
    const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
    const sender = (msg.key.participant || '').split('@')[0].split(':')[0];
    const isOwner = msg.key.fromMe || sender === PHONE;
    const send = (t) => sock.sendMessage(jid, { text: t });

    if (text === 'الاوامر') return send('🤖 أوامر البوت:\n\nحماية تشغيل\nحماية ايقاف\nالاوامر');
    if (text === 'حماية تشغيل' && isOwner) { protection[jid] = true; save(); return send('🛡️ تم تشغيل حماية الروابط'); }
    if (text === 'حماية ايقاف' && isOwner) { protection[jid] = false; save(); return send('🛡️ تم ايقاف حماية الروابط'); }

    if (protection[jid] && !isOwner && /(https?:\/\/|www\.|chat\.whatsapp\.com)/i.test(text)) {
      await sock.sendMessage(jid, { delete: msg.key });
      return send('🚫 ممنوع نشر الروابط هنا');
    }
  });
}
start();
