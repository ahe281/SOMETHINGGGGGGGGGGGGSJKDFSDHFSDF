-- supabase-schema.sql
-- ─────────────────────────────────────────────────────────────────────────────
-- Run this in: Supabase Dashboard → SQL Editor → New Query
-- Replaces Firebase Firestore collections + security rules
-- ─────────────────────────────────────────────────────────────────────────────

-- ── EXTENSIONS ───────────────────────────────────────────────────────────────
create extension if not exists "uuid-ossp";

-- ── PROFILES (replaces Firestore users/{uid}) ─────────────────────────────────
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text not null default 'Anonymous',
  email         text,
  phone         text,
  avatar_url    text,
  avatar_color  text not null default '#5865F2',
  bio           text not null default '',
  status        text not null default 'online' check (status in ('online','idle','dnd','offline')),
  friends       uuid[] not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz
);

alter table public.profiles enable row level security;
create policy "Authenticated users can read all profiles"
  on public.profiles for select using (auth.role() = 'authenticated');
create policy "Users can update their own profile"
  on public.profiles for update using (auth.uid() = id);
create policy "Users can insert their own profile"
  on public.profiles for insert with check (auth.uid() = id);

-- Auto-create a profile row when a new user signs up
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer as $$
begin
  insert into public.profiles (id, display_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1), 'User'),
    new.email
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();


-- ── SERVERS (replaces Firestore servers/{serverId}) ───────────────────────────
create table if not exists public.servers (
  id          uuid primary key default uuid_generate_v4(),
  name        text not null,
  description text not null default '',
  icon_color  text not null default '#5865F2',
  icon_url    text,
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now()
);

alter table public.servers enable row level security;
create policy "Authenticated users can read servers"
  on public.servers for select using (auth.role() = 'authenticated');
create policy "Authenticated users can create servers"
  on public.servers for insert with check (auth.uid() = owner_id);
create policy "Only owner can update/delete"
  on public.servers for update using (auth.uid() = owner_id);
create policy "Only owner can delete"
  on public.servers for delete using (auth.uid() = owner_id);


-- ── SERVER MEMBERS ────────────────────────────────────────────────────────────
create table if not exists public.server_members (
  server_id  uuid not null references public.servers(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  role       text not null default 'member' check (role in ('owner','admin','member')),
  joined_at  timestamptz not null default now(),
  primary key (server_id, user_id)
);

alter table public.server_members enable row level security;
create policy "Members are readable by authenticated users"
  on public.server_members for select using (auth.role() = 'authenticated');
create policy "Users can join servers"
  on public.server_members for insert with check (auth.uid() = user_id);
create policy "Users can leave servers"
  on public.server_members for delete using (auth.uid() = user_id);


-- ── CHANNELS (replaces Firestore servers/{id}/channels) ───────────────────────
create table if not exists public.channels (
  id          uuid primary key default uuid_generate_v4(),
  server_id   uuid not null references public.servers(id) on delete cascade,
  name        text not null,
  type        text not null default 'text' check (type in ('text','voice')),
  category    text not null default 'TEXT CHANNELS',
  position    int  not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.channels enable row level security;
create policy "Server members can read channels"
  on public.channels for select using (
    auth.role() = 'authenticated' and
    exists (select 1 from public.server_members where server_id = channels.server_id and user_id = auth.uid())
  );
create policy "Server members can create channels"
  on public.channels for insert with check (
    exists (select 1 from public.server_members where server_id = channels.server_id and user_id = auth.uid())
  );


-- ── MESSAGES (replaces Firestore channels/{id}/messages) ──────────────────────
create table if not exists public.messages (
  id               uuid primary key default uuid_generate_v4(),
  channel_id       uuid not null references public.channels(id) on delete cascade,
  author_id        uuid not null references public.profiles(id) on delete cascade,
  author_name      text not null,
  author_photo_url text,
  content          text not null,
  reactions        jsonb not null default '{}',
  read_by          uuid[] not null default '{}',
  edited_at        timestamptz,
  created_at       timestamptz not null default now()
);

alter table public.messages enable row level security;
create policy "Authenticated users can read messages"
  on public.messages for select using (auth.role() = 'authenticated');
create policy "Authenticated users can send messages"
  on public.messages for insert with check (auth.uid() = author_id);
create policy "Authors can update/delete their messages"
  on public.messages for update using (auth.uid() = author_id);
create policy "Authors can delete their messages"
  on public.messages for delete using (auth.uid() = author_id);

-- Enable realtime for messages
alter publication supabase_realtime add table public.messages;


-- ── TYPING INDICATORS ─────────────────────────────────────────────────────────
create table if not exists public.typing_indicators (
  channel_id   uuid not null references public.channels(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  display_name text not null,
  updated_at   timestamptz not null default now(),
  primary key (channel_id, user_id)
);

alter table public.typing_indicators enable row level security;
create policy "Typing indicators are public to authenticated"
  on public.typing_indicators for all using (auth.role() = 'authenticated')
  with check (auth.uid() = user_id);

alter publication supabase_realtime add table public.typing_indicators;


-- ── DM CHANNELS (replaces Firestore dmChannels) ───────────────────────────────
create table if not exists public.dm_channels (
  id            text primary key, -- uid1_uid2 sorted
  participants  uuid[] not null,
  last_message  jsonb,
  last_activity timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

alter table public.dm_channels enable row level security;
create policy "Participants can read their DM channels"
  on public.dm_channels for select using (auth.uid() = any(participants));
create policy "Authenticated users can create DM channels"
  on public.dm_channels for insert with check (auth.uid() = any(participants));
create policy "Participants can update DM channels"
  on public.dm_channels for update using (auth.uid() = any(participants));

alter publication supabase_realtime add table public.dm_channels;


-- ── DM MESSAGES ───────────────────────────────────────────────────────────────
create table if not exists public.dm_messages (
  id               uuid primary key default uuid_generate_v4(),
  channel_id       text not null references public.dm_channels(id) on delete cascade,
  author_id        uuid not null references public.profiles(id) on delete cascade,
  author_name      text not null,
  author_photo_url text,
  content          text not null,
  reactions        jsonb not null default '{}',
  read_by          uuid[] not null default '{}',
  created_at       timestamptz not null default now()
);

alter table public.dm_messages enable row level security;
create policy "Participants can read DM messages"
  on public.dm_messages for select using (
    exists (select 1 from public.dm_channels where id = dm_messages.channel_id and auth.uid() = any(participants))
  );
create policy "Authenticated users can send DMs"
  on public.dm_messages for insert with check (auth.uid() = author_id);
create policy "Authors can delete their DMs"
  on public.dm_messages for delete using (auth.uid() = author_id);

alter publication supabase_realtime add table public.dm_messages;


-- ── FRIEND REQUESTS ───────────────────────────────────────────────────────────
create table if not exists public.friend_requests (
  id        text primary key, -- fromUid_toUid
  from_uid  uuid not null references public.profiles(id) on delete cascade,
  to_uid    uuid not null references public.profiles(id) on delete cascade,
  status    text not null default 'pending' check (status in ('pending','accepted','rejected')),
  created_at timestamptz not null default now()
);

alter table public.friend_requests enable row level security;
create policy "Users can see requests involving them"
  on public.friend_requests for select using (auth.uid() = from_uid or auth.uid() = to_uid);
create policy "Users can send friend requests"
  on public.friend_requests for insert with check (auth.uid() = from_uid);
create policy "Users can update/delete requests involving them"
  on public.friend_requests for update using (auth.uid() = from_uid or auth.uid() = to_uid);
create policy "Users can delete requests involving them"
  on public.friend_requests for delete using (auth.uid() = from_uid or auth.uid() = to_uid);

alter publication supabase_realtime add table public.friend_requests;


-- ── FRIENDS ───────────────────────────────────────────────────────────────────
create table if not exists public.friends (
  id        text primary key, -- sorted uid_uid
  user_a    uuid not null references public.profiles(id) on delete cascade,
  user_b    uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.friends enable row level security;
create policy "Users can see their friendships"
  on public.friends for select using (auth.uid() = user_a or auth.uid() = user_b);
create policy "Users can create friendships"
  on public.friends for insert with check (auth.uid() = user_a or auth.uid() = user_b);
create policy "Users can delete friendships"
  on public.friends for delete using (auth.uid() = user_a or auth.uid() = user_b);

-- ─────────────────────────────────────────────────────────────────────────────
-- Done! All tables created with Row Level Security matching the original
-- Firestore rules. Enable Realtime for tables above in
--   Supabase Dashboard → Database → Replication → supabase_realtime
-- if the ALTER PUBLICATION commands above don't take effect automatically.
-- ─────────────────────────────────────────────────────────────────────────────
