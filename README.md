# ⚡ Nexus Chat
> A real-time Discord-style messenger built with Next.js 14 + Supabase

## Features
- 🔐 **Auth** — Email/Password, GitHub OAuth, Phone/SMS OTP
- 💬 **Live Messaging** — Supabase Realtime subscriptions (Postgres changes)
- 🟢 **Presence** — Online/idle/dnd/offline via Supabase Realtime Presence
- ⌨️  **Typing Indicators** — See who's typing in real time
- ✓✓ **Read Receipts** — Know when your messages are read
- 😊 **Reactions** — Emoji reactions on any message
- 🖊️  **Edit / Delete** — Full message management
- 🗂️  **Servers & Channels** — Create servers, text + voice channels
- 💌 **Direct Messages** — Private one-on-one conversations
- 👥 **Friends** — Friend system with requests
- ⚙️  **Settings** — User profile, server management

---

## Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Create a Supabase project
1. Go to [supabase.com](https://supabase.com) and create a new project
2. Enable these Auth providers in **Authentication → Providers**:
   - ✅ **Email** (toggle "Confirm email" as needed)
   - ✅ **GitHub** (needs a GitHub OAuth App — see [Supabase docs](https://supabase.com/docs/guides/auth/social-login/auth-github))
   - ✅ **Phone** (needs a Twilio account for SMS)

### 3. Configure environment
```bash
cp .env.local.example .env.local
# Fill in your Supabase Project URL and anon key
# Found in: Supabase Dashboard → Settings → API
```

### 4. Create the database schema
In **Supabase Dashboard → SQL Editor**, paste and run the contents of `supabase-schema.sql`.

This creates all tables, Row Level Security policies, and a trigger that
automatically creates a profile row when a user signs up.

### 5. Enable Realtime
In **Supabase Dashboard → Database → Replication**, confirm that these tables
are listed under `supabase_realtime`:
- `messages`, `dm_messages`, `typing_indicators`, `dm_channels`, `friend_requests`

(The schema SQL attempts this automatically via `ALTER PUBLICATION`.)

### 6. Run the app
```bash
npm run dev
# Open http://localhost:3000
```

---

## Project Structure
```
nexus-chat/
├── app/
│   └── page.jsx              # Main app UI (all components)
├── lib/
│   ├── supabase.js           # Supabase client initialization
│   ├── db.js                 # All database operations (replaces firebase db.js)
│   └── auth.js               # Authentication methods (replaces firebase auth.js)
├── supabase-schema.sql       # Postgres schema + RLS policies (replaces firestore.rules)
├── .env.local.example        # Environment template
└── package.json
```

---

## Firebase → Supabase Migration Map

| Firebase                       | Supabase equivalent                          |
|-------------------------------|----------------------------------------------|
| `firebase.js`                  | `lib/supabase.js`                            |
| `firebase/auth`                | `supabase.auth.*`                            |
| `firebase/firestore`           | `supabase.from('table').*`                   |
| `firebase/database` (RTDB)     | `supabase.channel().on('presence', ...)`     |
| `onSnapshot(query, cb)`        | `.channel().on('postgres_changes', ..., cb)` |
| `firestore.rules`              | Row Level Security in `supabase-schema.sql`  |
| `serverTimestamp()`            | `now()` default in Postgres / `new Date()`   |
| `writeBatch()`                 | Postgres transactions via RPC or sequential  |
| `arrayUnion(uid)`              | JS array spread + `.update()`                |

---

## Supabase Data Model

```
profiles          # User profiles (mirrors auth.users)
servers           # Server info
server_members    # Server membership + roles
channels          # Text / voice channels per server
messages          # Channel messages (with reactions, read_by)
typing_indicators # Real-time typing state
dm_channels       # DM conversations (id = sorted uid pair)
dm_messages       # DM messages
friend_requests   # Pending friend requests
friends           # Accepted friendships
```

---

## Deploy

```bash
# Vercel (recommended)
npx vercel --prod
```

Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to your
Vercel project's environment variables.

---

Built with ❤️ using Next.js 14, Supabase, and React 18.
