// lib/db.js
// ─────────────────────────────────────────────────────────────────────────────
// All database operations — powered by Supabase (Postgres + Realtime)
// Replaces Firebase db.js (Firestore + Realtime Database)
//
// Expected Supabase tables (run supabase-schema.sql to create them):
//   profiles, servers, server_members, channels,
//   messages, dm_channels, dm_messages,
//   typing_indicators, friend_requests, friends
// ─────────────────────────────────────────────────────────────────────────────
import { supabase } from "./supabase";

// ─── USERS / PROFILES ────────────────────────────────────────────────────────

export async function createUserProfile(uid, data) {
  const { error } = await supabase.from("profiles").upsert({
    id: uid,
    display_name: data.display_name || data.displayName || "Anonymous",
    email: data.email ?? null,
    phone: data.phone ?? null,
    avatar_url: data.avatar_url ?? data.photoURL ?? null,
    avatar_color: data.avatar_color ?? randomColor(),
    bio: "",
    status: "online",
    created_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function getUserProfile(uid) {
  const { data, error } = await supabase
    .from("profiles").select("*").eq("id", uid).single();
  if (error && error.code !== "PGRST116") throw error; // PGRST116 = no rows
  return data ?? null;
}

export async function updateUserProfile(uid, updates) {
  const { error } = await supabase
    .from("profiles")
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq("id", uid);
  if (error) throw error;
}

/**
 * Subscribe to live updates for a single user profile.
 * Returns an unsubscribe function.
 */
export function subscribeToUser(uid, callback) {
  // Fetch initial value
  getUserProfile(uid).then(callback);

  const channel = supabase
    .channel(`profile:${uid}`)
    .on("postgres_changes", {
      event: "*", schema: "public", table: "profiles", filter: `id=eq.${uid}`,
    }, payload => callback(payload.new))
    .subscribe();

  return () => supabase.removeChannel(channel);
}

export async function searchUsers(queryStr) {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .ilike("display_name", `${queryStr}%`)
    .limit(10);
  if (error) throw error;
  return data ?? [];
}

// ─── PRESENCE ─────────────────────────────────────────────────────────────────
// Supabase Presence uses Realtime channels instead of Firebase RTDB

/**
 * Track the current user's online presence in a shared channel.
 * Returns an unsubscribe function.
 */
export function setUserPresence(uid) {
  const channel = supabase.channel("global_presence", {
    config: { presence: { key: uid } },
  });

  channel
    .on("presence", { event: "sync" }, () => {})
    .subscribe(async status => {
      if (status === "SUBSCRIBED") {
        await channel.track({ state: "online", uid, lastSeen: new Date().toISOString() });
      }
    });

  // Update profile status to offline on page unload
  if (typeof window !== "undefined") {
    window.addEventListener("beforeunload", () => {
      updateUserProfile(uid, { status: "offline" }).catch(() => {});
    });
  }

  return () => supabase.removeChannel(channel);
}

export function subscribeToPresence(uid, callback) {
  const channel = supabase.channel(`presence:${uid}`);
  channel
    .on("presence", { event: "sync" }, () => {
      const state = channel.presenceState();
      const entry = state[uid]?.[0] ?? null;
      callback(entry);
    })
    .subscribe();
  return () => supabase.removeChannel(channel);
}

// ─── SERVERS ──────────────────────────────────────────────────────────────────

export async function createServer(data, ownerId) {
  const { data: server, error } = await supabase
    .from("servers")
    .insert({
      name: data.name,
      description: data.description ?? "",
      icon_color: data.iconColor ?? "#5865F2",
      icon_url: data.iconURL ?? null,
      owner_id: ownerId,
    })
    .select().single();
  if (error) throw error;

  // Add owner as member
  await supabase.from("server_members").insert({
    server_id: server.id, user_id: ownerId, role: "owner",
  });

  // Create default channels
  await supabase.from("channels").insert([
    { server_id: server.id, name: "general",   type: "text",  category: "TEXT CHANNELS",  position: 0 },
    { server_id: server.id, name: "off-topic",  type: "text",  category: "TEXT CHANNELS",  position: 1 },
    { server_id: server.id, name: "General",    type: "voice", category: "VOICE CHANNELS", position: 2 },
  ]);

  return server.id;
}

export async function getUserServers(uid) {
  const { data, error } = await supabase
    .from("server_members")
    .select("role, servers(*)")
    .eq("user_id", uid);
  if (error) throw error;
  return (data ?? []).map(r => ({ ...r.servers, myRole: r.role }));
}

/**
 * Subscribe to live server list for a user.
 * Note: Supabase doesn't natively support joined realtime; we re-fetch on any change.
 */
export function subscribeToServers(uid, callback) {
  getUserServers(uid).then(callback);

  const channel = supabase
    .channel(`servers:${uid}`)
    .on("postgres_changes", {
      event: "*", schema: "public", table: "server_members", filter: `user_id=eq.${uid}`,
    }, () => getUserServers(uid).then(callback))
    .subscribe();

  return () => supabase.removeChannel(channel);
}

export async function joinServer(serverId, uid) {
  const { error } = await supabase.from("server_members").upsert({
    server_id: serverId, user_id: uid, role: "member",
  });
  if (error) throw error;
}

export async function getServerMembers(serverId) {
  const { data, error } = await supabase
    .from("server_members")
    .select("role, profiles(*)")
    .eq("server_id", serverId);
  if (error) throw error;
  return (data ?? []).map(r => ({ ...r.profiles, role: r.role }));
}

// ─── CHANNELS ─────────────────────────────────────────────────────────────────

export async function getChannels(serverId) {
  const { data, error } = await supabase
    .from("channels").select("*").eq("server_id", serverId).order("position");
  if (error) throw error;
  return data ?? [];
}

export function subscribeToChannels(serverId, callback) {
  getChannels(serverId).then(callback);

  const channel = supabase
    .channel(`channels:${serverId}`)
    .on("postgres_changes", {
      event: "*", schema: "public", table: "channels", filter: `server_id=eq.${serverId}`,
    }, () => getChannels(serverId).then(callback))
    .subscribe();

  return () => supabase.removeChannel(channel);
}

export async function createChannel(serverId, data) {
  const { error } = await supabase.from("channels").insert({
    ...data, server_id: serverId,
  });
  if (error) throw error;
}

// ─── MESSAGES ─────────────────────────────────────────────────────────────────

export async function getMessages(channelId, msgLimit = 50) {
  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("channel_id", channelId)
    .order("created_at", { ascending: true })
    .limit(msgLimit);
  if (error) throw error;
  return data ?? [];
}

export function subscribeToMessages(channelId, callback, msgLimit = 50) {
  // Fetch initial messages
  getMessages(channelId, msgLimit).then(callback);

  const channel = supabase
    .channel(`messages:${channelId}`)
    .on("postgres_changes", {
      event: "*", schema: "public", table: "messages", filter: `channel_id=eq.${channelId}`,
    }, () => getMessages(channelId, msgLimit).then(callback))
    .subscribe();

  return () => supabase.removeChannel(channel);
}

export async function sendMessage(channelId, { content, authorId, authorName, authorPhotoURL }) {
  const { data, error } = await supabase.from("messages").insert({
    channel_id: channelId,
    content,
    author_id: authorId,
    author_name: authorName,
    author_photo_url: authorPhotoURL ?? null,
    reactions: {},
    read_by: [authorId],
  }).select().single();
  if (error) throw error;
  return data.id;
}

export async function editMessage(channelId, messageId, newContent) {
  const { error } = await supabase
    .from("messages")
    .update({ content: newContent, edited_at: new Date().toISOString() })
    .eq("id", messageId)
    .eq("channel_id", channelId);
  if (error) throw error;
}

export async function deleteMessage(channelId, messageId) {
  const { error } = await supabase
    .from("messages")
    .delete()
    .eq("id", messageId)
    .eq("channel_id", channelId);
  if (error) throw error;
}

export async function addReaction(channelId, messageId, emoji, uid) {
  // Fetch current reactions, toggle the user's uid in the emoji array
  const { data, error } = await supabase
    .from("messages").select("reactions").eq("id", messageId).single();
  if (error) throw error;

  const reactions = data.reactions ?? {};
  const users = reactions[emoji] ?? [];
  reactions[emoji] = users.includes(uid)
    ? users.filter(u => u !== uid)
    : [...users, uid];

  const { error: upErr } = await supabase
    .from("messages").update({ reactions }).eq("id", messageId);
  if (upErr) throw upErr;
}

export async function markAsRead(channelId, messageId, uid) {
  const { data } = await supabase
    .from("messages").select("read_by").eq("id", messageId).single();
  const readBy = data?.read_by ?? [];
  if (!readBy.includes(uid)) {
    await supabase
      .from("messages")
      .update({ read_by: [...readBy, uid] })
      .eq("id", messageId);
  }
}

// ─── TYPING INDICATORS ────────────────────────────────────────────────────────

export async function setTyping(channelId, uid, displayName, isTyping) {
  if (isTyping) {
    await supabase.from("typing_indicators").upsert({
      channel_id: channelId,
      user_id: uid,
      display_name: displayName,
      updated_at: new Date().toISOString(),
    });
  } else {
    await supabase.from("typing_indicators")
      .delete().eq("channel_id", channelId).eq("user_id", uid);
  }
}

export function subscribeToTyping(channelId, currentUid, callback) {
  const fetch = () =>
    supabase
      .from("typing_indicators")
      .select("display_name, user_id, updated_at")
      .eq("channel_id", channelId)
      .then(({ data }) => {
        const now = Date.now();
        // Ignore stale indicators older than 5 seconds
        const typers = (data ?? [])
          .filter(t => t.user_id !== currentUid && now - new Date(t.updated_at).getTime() < 5000)
          .map(t => t.display_name);
        callback(typers);
      });

  fetch();

  const channel = supabase
    .channel(`typing:${channelId}`)
    .on("postgres_changes", {
      event: "*", schema: "public", table: "typing_indicators", filter: `channel_id=eq.${channelId}`,
    }, fetch)
    .subscribe();

  return () => supabase.removeChannel(channel);
}

// ─── DIRECT MESSAGES ──────────────────────────────────────────────────────────

export function getDMChannelId(uid1, uid2) {
  return [uid1, uid2].sort().join("_");
}

export async function ensureDMChannel(uid1, uid2) {
  const channelId = getDMChannelId(uid1, uid2);
  const { data } = await supabase
    .from("dm_channels").select("id").eq("id", channelId).single();
  if (!data) {
    await supabase.from("dm_channels").insert({
      id: channelId,
      participants: [uid1, uid2],
    });
  }
  return channelId;
}

export function subscribeToDMChannels(uid, callback) {
  const fetch = () =>
    supabase
      .from("dm_channels")
      .select("*")
      .contains("participants", [uid])
      .order("last_activity", { ascending: false })
      .then(({ data }) => callback(data ?? []));

  fetch();

  const channel = supabase
    .channel(`dm_channels:${uid}`)
    .on("postgres_changes", {
      event: "*", schema: "public", table: "dm_channels",
    }, fetch)
    .subscribe();

  return () => supabase.removeChannel(channel);
}

export function subscribeToDMMessages(dmChannelId, callback) {
  const fetch = () =>
    supabase
      .from("dm_messages")
      .select("*")
      .eq("channel_id", dmChannelId)
      .order("created_at", { ascending: true })
      .limit(100)
      .then(({ data }) => callback(data ?? []));

  fetch();

  const channel = supabase
    .channel(`dm_messages:${dmChannelId}`)
    .on("postgres_changes", {
      event: "*", schema: "public", table: "dm_messages", filter: `channel_id=eq.${dmChannelId}`,
    }, fetch)
    .subscribe();

  return () => supabase.removeChannel(channel);
}

export async function sendDM(dmChannelId, { content, authorId, authorName, authorPhotoURL }) {
  const { error } = await supabase.from("dm_messages").insert({
    channel_id: dmChannelId,
    content, author_id: authorId, author_name: authorName,
    author_photo_url: authorPhotoURL ?? null,
    read_by: [authorId],
    reactions: {},
  });
  if (error) throw error;

  await supabase.from("dm_channels").update({
    last_message: { content, author_name: authorName },
    last_activity: new Date().toISOString(),
  }).eq("id", dmChannelId);
}

// ─── FRIENDS ──────────────────────────────────────────────────────────────────

export async function sendFriendRequest(fromUid, toUid) {
  const { error } = await supabase.from("friend_requests").upsert({
    id: `${fromUid}_${toUid}`,
    from_uid: fromUid,
    to_uid: toUid,
    status: "pending",
  });
  if (error) throw error;
}

export async function acceptFriendRequest(fromUid, toUid) {
  // Delete the request and create a bilateral friendship record
  await supabase.from("friend_requests").delete().eq("id", `${fromUid}_${toUid}`);
  await supabase.from("friends").upsert({
    id: [fromUid, toUid].sort().join("_"),
    user_a: fromUid, user_b: toUid,
  });
}

export function subscribeToFriendRequests(uid, callback) {
  const fetch = () =>
    supabase
      .from("friend_requests")
      .select("*, profiles!friend_requests_from_uid_fkey(*)")
      .eq("to_uid", uid)
      .eq("status", "pending")
      .then(({ data }) => callback(data ?? []));

  fetch();

  const channel = supabase
    .channel(`friend_requests:${uid}`)
    .on("postgres_changes", {
      event: "*", schema: "public", table: "friend_requests", filter: `to_uid=eq.${uid}`,
    }, fetch)
    .subscribe();

  return () => supabase.removeChannel(channel);
}

export async function getFriends(uid) {
  const { data, error } = await supabase
    .from("friends")
    .select("*, profiles!friends_user_a_fkey(*), profilesB:profiles!friends_user_b_fkey(*)")
    .or(`user_a.eq.${uid},user_b.eq.${uid}`);
  if (error) throw error;
  return (data ?? []).map(row => row.user_a === uid ? row.profilesB : row.profiles);
}

// ─── INTERNAL HELPERS ─────────────────────────────────────────────────────────

function randomColor() {
  const colors = ["#5865F2","#ED4245","#3BA55D","#FAA61A","#EB459E","#FF7E1C","#00B0F4","#9B59B6"];
  return colors[Math.floor(Math.random() * colors.length)];
}
