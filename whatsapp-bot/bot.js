const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const fs = require('fs');
const path = require('path');

const API_BASE_URL = 'http://localhost:4000';

const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    },
    webVersion: '2.2412.54', // Specific stable version
    webVersionCache: {
        type: 'remote',
        remotePath: 'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.2412.54.html'
    }
});

client.on('qr', (qr) => {
    console.log('QR RECEIVED. Scan this with your WhatsApp:');
    qrcode.generate(qr, { small: true });
    try {
        const qrPath = path.join(__dirname, '../finance-tracker/public/qr.txt');
        fs.writeFileSync(qrPath, qr, 'utf8');
        console.log('Saved raw QR string to:', qrPath);
    } catch (e) {
        console.error('Failed to save QR code:', e);
    }
});

client.on('ready', () => {
    console.log('Client is ready!');
    console.log('Logged in as:', client.info.me.user);
    try {
        const qrPath = path.join(__dirname, '../finance-tracker/public/qr.txt');
        fs.writeFileSync(qrPath, 'ready', 'utf8');
        console.log('Cleared QR file. Status: ready.');
    } catch (e) {}
});

// Helper to clean serialized WhatsApp JID to plain phone digits
function cleanPhone(fromJid) {
    return fromJid.split('@')[0].replace(/\D/g, '');
}

client.on('message_create', async (msg) => {
    const isStatus = msg.isStatus || msg.from === 'status@broadcast';
    if (isStatus) return;

    // Filter out our own messages unless it's a self-chat
    if (msg.fromMe && msg.to !== client.info.me._serialized) {
        return;
    }

    const phone = cleanPhone(msg.from);
    const body = msg.body || '';

    // Delegate message parsing and execution to server-side AI pipeline
    try {
        const response = await fetch(`${API_BASE_URL}/finance/whatsapp/message`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone, message: body })
        });

        if (!response.ok) {
            throw new Error(`Server returned status ${response.status}`);
        }

        const data = await response.json();
        
        // Reply back to user via WhatsApp
        if (data.reply) {
            msg.reply(data.reply);
        }

        // If transaction was successfully created, write to whatsapp_txns.json for frontend polling sync
        if (data.transaction) {
            const dataPath = path.join(__dirname, '../finance-tracker/public/whatsapp_txns.json');
            let currentData = [];
            try {
                if (fs.existsSync(dataPath)) {
                    currentData = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
                }
            } catch (err) {
                console.error('Error reading whatsapp_txns.json:', err);
            }
            
            currentData.push({
                ...data.transaction,
                whatsappId: `wa-${Date.now()}-${Math.floor(Math.random() * 1000)}`
            });

            try {
                fs.writeFileSync(dataPath, JSON.stringify(currentData, null, 2));
            } catch (err) {
                console.error('Error writing whatsapp_txns.json:', err);
            }
        }
    } catch (err) {
        console.error('Failed to communicate with Thogai API server:', err.message);
    }
});

// Active polling every 15 seconds to fetch pending OTP codes and send them
setInterval(async () => {
    try {
        const response = await fetch(`${API_BASE_URL}/finance/whatsapp/poll`);
        if (response.ok) {
            const data = await response.json();
            if (data.pending && data.pending.length > 0) {
                for (const item of data.pending) {
                    const jid = `${item.phone}@c.us`;
                    console.log(`Sending verification OTP ${item.otp} to user ${item.phone}`);
                    try {
                        await client.sendMessage(jid, `Your Thogai verification code is: ${item.otp}`);
                    } catch (sendErr) {
                        console.error(`Failed to send message to ${jid}:`, sendErr.message);
                    }
                }
            }
        }
    } catch (err) {
        console.warn('API server offline or unreachable for polling link requests:', err.message);
    }
}, 15000);

client.initialize();
