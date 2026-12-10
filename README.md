# 🎫 TicketTT — Premium Discord Ticket Bot

**100% serverless Discord ticket bot** — Vercel pe host hota hai, koi VPS/Dyno nahi chahiye.
Gateway/intents ki zaroorat nahi: sab kuch Discord **Interactions (HTTP)** se chalta hai, isliye bot hamesha online rehta hai.

---

## ✨ Features

| Feature | Detail |
| --- | --- |
| 🎫 `/panel` | Premium banner image wala panel embed + dropdown category selector |
| 🔒 Private tickets | Har ticket apna private channel — `@everyone` hidden, sirf opener + staff |
| 🤝 Claim system | Staff ticket claim kare, embed live update hota hai (status → yellow) |
| ➕ Add User | Modal se kisi bhi user ko ticket me add karo |
| 🔒 Close + Modal reason | Close button → reason modal → confirmation |
| 📄 HTML Transcript | Close pe poore chat ka dark-themed HTML transcript banta hai |
| 📥 Transcript delivery | Log channel me upload, warna opener ko DM (dono fail → channel safe rehta hai) |
| `/close` slash | Button ke alawa command se bhi close (reason optional) |
| 🛡️ Ed25519 verify | Har webhook request signature-verified hai |

---

## 🚀 Setup (5 minute)

### 1. Discord Application banao
1. [discord.com/developers/applications](https://discord.com/developers/applications) → **New Application**
2. **Bot** tab → *Reset Token* → ye `DISCORD_BOT_TOKEN` hai
3. Wahi page pe **Public Key** → ye `DISCORD_PUBLIC_KEY` hai
4. *Privileged Gateway Intents* koi zaroorat nahi (serverless bot hai)

**Bot ko server me invite karo** (ye link banao, `YOUR_APP_ID` badal do):

```
https://discord.com/oauth2/authorize?client_id=YOUR_APP_ID&scope=bot%20applications.commands&permissions=116816
```

> Permissions (116816) = View Channel, Send Messages, Embed Links, Attach Files, Read History, Manage Channels — exactly itna hi chahiye.

### 2. Commands register karo

```bash
npm install
DISCORD_BOT_TOKEN=your_token GUILD_ID=your_server_id npm run register   # instant (test server)
DISCORD_BOT_TOKEN=your_token npm run register                           # global (sab servers, ~1 ghanta)
```

### 3. Vercel pe deploy karo

```bash
npm i -g vercel
vercel login
vercel                          # project banao
vercel env add DISCORD_PUBLIC_KEY
vercel env add DISCORD_BOT_TOKEN
vercel --prod
```

Ya **GitHub import**: repo push karo → [vercel.com/new](https://vercel.com/new) → import →
*Environment Variables* me `DISCORD_PUBLIC_KEY` + `DISCORD_BOT_TOKEN` add → **Deploy**.

> Local test ke liye: `vercel dev` (needs `vercel.json` redirect? no — sirf `npm run dev`).

### 4. Discord ko batavo ki aapka endpoint kahan hai
1. Discord Developer Portal → **General Information** → **Interactions Endpoint URL**
2. Daalo: `https://YOUR-PROJECT.vercel.app/api/interactions`
3. Save karo — Discord khud test ping bhejega ✅

### 5. Panel post karo
Server me (admin permission):

```
/panel category:#tickets staff_role:@Staff log_channel:#ticket-logs
```

Bas! Dropdown select karo → private ticket ban jayega.

---

## 🧭 Flow

```
/panel  ──►  Embed + banner + dropdown
                │  (user type choose kare)
                ▼
        #ticket-support-xxxx   (private channel)
        ┌─────────────────────────────┐
        │ 🎫 Welcome embed            │
        │ [🔒 Close] [🤝 Claim] [➕ Add]│
        └─────────────────────────────┘
                │  Close → reason modal
                ▼
        HTML transcript ──► #ticket-logs (ya opener ko DM)
                ▼
        Channel deleted 🔒
```

## 🛠️ Project structure

```
api/interactions.js      ← Discord webhook endpoint (sab yahin hai)
lib/discord.js           ← Ed25519 verify + REST helpers
lib/transcript.js        ← HTML transcript generator
lib/panelAsset.js        ← panel banner (bundled base64)
scripts/register-commands.js
public/panel.jpg         ← original banner asset
```

## ❓ FAQ

**Q: Bot 24/7 online hai?**  
Haan — serverless hai, koi process crash nahi hota. Discord aapke endpoint ko jab bulaye tabhi code chalta hai.

**Q: Database kyun nahi?**  
Har cheez Discord me hi store hoti hai — panel config `custom_id` me, ticket metadata channel **topic** me. Zero setup, zero cost.

**Q: Transcript kitne messages ka?**  
Last **300 messages** (HTML file, dark theme).

**Q: Commands turant nahi dikhe?**  
Guild register karo (`GUILD_ID` ke saath) — instant. Global me ~1 ghanta lagta hai.
