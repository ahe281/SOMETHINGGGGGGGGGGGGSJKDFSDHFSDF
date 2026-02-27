"use client";
/**
 * NEXUS CHAT — Real-time Discord-style messenger
 * Powered by Next.js 14 + Supabase
 *
 * Place in: app/page.jsx
 * Requires: npm install @supabase/supabase-js @supabase/auth-helpers-nextjs
 *
 * .env.local:
 *   NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
 *   NEXT_PUBLIC_SUPABASE_ANON_KEY=your_anon_key
 */

import { useState, useEffect, useRef, useCallback } from "react";
import { createClient } from "@supabase/supabase-js";

// ─────────────────────────────────────────────────────────────────────────────
// SUPABASE CLIENT
// ─────────────────────────────────────────────────────────────────────────────
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

// ─────────────────────────────────────────────────────────────────────────────
// DESIGN TOKENS
// ─────────────────────────────────────────────────────────────────────────────
const C = {
  bg:        "#0B0C0F",
  bgSecond:  "#111216",
  bgThird:   "#16181D",
  bgHover:   "#1C1E24",
  bgActive:  "#212330",
  border:    "#1E2028",
  accent:    "#5865F2",
  accentHov: "#4752C4",
  green:     "#3BA55D",
  yellow:    "#FAA61A",
  red:       "#ED4245",
  pink:      "#EB459E",
  text:      "#DCDDDE",
  textMuted: "#72767D",
  textFaint: "#4E5058",
  white:     "#F2F3F5",
};

const statusColor = s =>
  ({ online: C.green, idle: C.yellow, dnd: C.red, offline: C.textFaint })[s] || C.textFaint;

function timeStr(d) {
  if (!d) return "";
  const dt = new Date(d);
  const diff = Date.now() - dt;
  if (diff < 60000) return "just now";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return dt.toLocaleDateString([], { month: "short", day: "numeric" });
}

function randomColor() {
  const colors = ["#5865F2","#ED4245","#3BA55D","#FAA61A","#EB459E","#FF7E1C","#00B0F4","#9B59B6"];
  return colors[Math.floor(Math.random() * colors.length)];
}

// ─────────────────────────────────────────────────────────────────────────────
// SUPABASE AUTH HELPERS
// ─────────────────────────────────────────────────────────────────────────────
async function signUpEmail(email, password, username) {
  const { data, error } = await supabase.auth.signUp({
    email, password,
    options: { data: { username, full_name: username } },
  });
  if (error) throw error;
  return data.user;
}

async function signInEmail(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.user;
}

async function signInGithub() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo: window.location.origin },
  });
  if (error) throw error;
}

async function signInPhone(phone) {
  const { error } = await supabase.auth.signInWithOtp({ phone });
  if (error) throw error;
}

async function verifyPhoneOTP(phone, token) {
  const { data, error } = await supabase.auth.verifyOtp({ phone, token, type: "sms" });
  if (error) throw error;
  return data.user;
}

async function signOut() {
  await supabase.auth.signOut();
}

// ─────────────────────────────────────────────────────────────────────────────
// SUPABASE DB HELPERS
// ─────────────────────────────────────────────────────────────────────────────
async function getProfile(uid) {
  const { data } = await supabase.from("servers").update({ member_count: 1 }).eq("id", server.id);
  return data;
}

async function updateProfile(uid, updates) {
  const { error } = await supabase.from("profiles").update({ ...updates, updated_at: new Date().toISOString() }).eq("id", uid);
  if (error) throw error;
}

async function getUserServers(uid) {
  const { data, error } = await supabase
    .from("server_members")
    .select("server_id, role, servers(*)")
    .eq("user_id", uid);
  if (error) throw error;
  return (data || []).map(r => ({ ...r.servers, myRole: r.role }));
}

async function createServer(uid, name, iconColor) {
  const { data: server, error } = await supabase
    .from("servers")
    .insert({ name, icon_color: iconColor, owner_id: uid })
    .select().single();
  if (error) throw error;
  await supabase.from("server_members").insert({ server_id: server.id, user_id: uid, role: "owner" });
  await supabase.from("channels").insert([
    { server_id: server.id, name: "general",   type: "text",  category: "TEXT CHANNELS",  position: 0 },
    { server_id: server.id, name: "off-topic",  type: "text",  category: "TEXT CHANNELS",  position: 1 },
    { server_id: server.id, name: "General",    type: "voice", category: "VOICE CHANNELS", position: 2 },
  ]);
  return server;
}

async function getChannels(serverId) {
  const { data, error } = await supabase
    .from("channels").select("*").eq("server_id", serverId).order("position");
  if (error) throw error;
  return data || [];
}

async function getServerMembers(serverId) {
  const { data, error } = await supabase
    .from("server_members")
    .select("role, profiles(*)")
    .eq("server_id", serverId);
  if (error) throw error;
  return (data || []).map(r => ({ ...r.profiles, role: r.role }));
}

async function getMessages(channelId, limit = 50) {
  const { data, error } = await supabase
    .from("messages")
    .select("*, profiles(id, display_name, avatar_color, avatar_url), reactions(id, emoji, user_id)")
    .eq("channel_id", channelId)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw error;
  return (data || []).map((m, i, arr) => {
    const prev = arr[i - 1];
    const grouped = prev && prev.author_id === m.author_id &&
      new Date(m.created_at) - new Date(prev.created_at) < 300000;
    const reactionMap = {};
    (m.reactions || []).forEach(r => {
      if (!reactionMap[r.emoji]) reactionMap[r.emoji] = [];
      reactionMap[r.emoji].push(r.user_id);
    });
    return { ...m, grouped, reactionMap };
  });
}

async function sendMessage(channelId, authorId, content) {
  const { data, error } = await supabase
    .from("messages")
    .insert({ channel_id: channelId, author_id: authorId, content })
    .select("*, profiles(id, display_name, avatar_color), reactions(id, emoji, user_id)")
    .single();
  if (error) throw error;
  return data;
}

async function editMessage(messageId, content) {
  const { error } = await supabase
    .from("messages").update({ content, edited_at: new Date().toISOString() }).eq("id", messageId);
  if (error) throw error;
}

async function deleteMessage(messageId) {
  const { error } = await supabase.from("messages").delete().eq("id", messageId);
  if (error) throw error;
}

async function toggleReaction(messageId, userId, emoji) {
  const { data: existing } = await supabase
    .from("reactions")
    .select("id").eq("message_id", messageId).eq("user_id", userId).eq("emoji", emoji).single();
  if (existing) {
    await supabase.from("reactions").delete().eq("id", existing.id);
  } else {
    await supabase.from("reactions").insert({ message_id: messageId, user_id: userId, emoji });
  }
}

async function setTyping(channelId, userId, displayName, isTyping) {
  if (isTyping) {
    await supabase.from("typing_indicators").upsert(
      { channel_id: channelId, user_id: userId, display_name: displayName, updated_at: new Date().toISOString() },
      { onConflict: "channel_id,user_id" }
    );
  } else {
    await supabase.from("typing_indicators")
      .delete().eq("channel_id", channelId).eq("user_id", userId);
  }
}

async function getFriends(uid) {
  const { data } = await supabase
    .from("friends")
    .select("*, a:profiles!friends_user_a_fkey(id,display_name,avatar_color,status), b:profiles!friends_user_b_fkey(id,display_name,avatar_color,status)")
    .or(`user_a.eq.${uid},user_b.eq.${uid}`);
  return (data || []).map(f => f.user_a === uid ? f.b : f.a);
}

async function sendFriendRequest(fromUid, toUid) {
  const { error } = await supabase.from("friendships").insert({ requester_id: fromUid, addressee_id: toUid });
  if (error) throw error;
}

async function searchUsers(query) {
  const { data } = await supabase
    .from("profiles").select("*")
    .ilike("username", `%${query}%`).limit(8);
  return data || [];
}

async function getOrCreateDM(uid1, uid2) {
  // Find existing DM
  const { data: existing } = await supabase
    .from("dm_participants")
    .select("dm_channel_id")
    .eq("user_id", uid1);
  const myChannels = (existing || []).map(r => r.dm_channel_id);
  if (myChannels.length > 0) {
    const { data: shared } = await supabase
      .from("dm_participants")
      .select("dm_channel_id")
      .eq("user_id", uid2)
      .in("dm_channel_id", myChannels);
    if (shared && shared.length > 0) return shared[0].dm_channel_id;
  }
  // Create new DM channel
  const { data: channel } = await supabase.from("dm_channels").insert({}).select().single();
  await supabase.from("dm_participants").insert([
    { dm_channel_id: channel.id, user_id: uid1 },
    { dm_channel_id: channel.id, user_id: uid2 },
  ]);
  return channel.id;
}

async function getDMMessages(dmChannelId, limit = 100) {
  const { data, error } = await supabase
    .from("direct_messages")
    .select("*, profiles(id, display_name, avatar_color)")
    .eq("dm_channel_id", dmChannelId)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw error;
  return (data || []).map((m, i, arr) => {
    const prev = arr[i - 1];
    return { ...m, grouped: prev && prev.author_id === m.author_id && new Date(m.created_at) - new Date(prev.created_at) < 300000 };
  });
}

async function sendDM(dmChannelId, authorId, content) {
  const { data, error } = await supabase
    .from("direct_messages")
    .insert({ dm_channel_id: dmChannelId, author_id: authorId, content, read_by: [authorId] })
    .select("*, profiles(id, display_name, avatar_color)")
    .single();
  if (error) throw error;
  return data;
}

async function updatePresence(uid, status) {
  await supabase.from("profiles").update({ status }).eq("id", uid);
}

// ─────────────────────────────────────────────────────────────────────────────
// PRIMITIVES
// ─────────────────────────────────────────────────────────────────────────────
function Avatar({ name, color, url, size = 36, status, onClick }) {
  return (
    <div onClick={onClick} style={{ position: "relative", width: size, height: size, flexShrink: 0, cursor: onClick ? "pointer" : "default" }}>
      {url ? (
        <img src={url} style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover" }} alt={name} />
      ) : (
        <div style={{
          width: size, height: size, borderRadius: "50%", background: color || C.accent,
          display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: size * 0.37, fontWeight: 700, color: "#fff", fontFamily: "'DM Sans', sans-serif",
        }}>{(name || "?").slice(0, 2).toUpperCase()}</div>
      )}
      {status && (
        <div style={{
          position: "absolute", bottom: -1, right: -1,
          width: size * 0.33, height: size * 0.33, borderRadius: "50%",
          background: statusColor(status), border: `2px solid ${C.bgSecond}`,
        }} />
      )}
    </div>
  );
}

function IconBtn({ icon, title, onClick, active }) {
  const [hov, setHov] = useState(false);
  return (
    <button onClick={onClick} title={title}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        background: active || hov ? C.bgHover : "transparent", border: "none",
        color: active ? C.white : C.textMuted, width: 32, height: 32, borderRadius: 6,
        cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
        fontSize: 16, transition: "all 0.12s", flexShrink: 0,
      }}>{icon}</button>
  );
}

function Tip({ text, children, side = "right" }) {
  const [show, setShow] = useState(false);
  const pos = {
    right:  { left: "calc(100% + 10px)", top: "50%", transform: "translateY(-50%)" },
    top:    { bottom: "calc(100% + 8px)", left: "50%", transform: "translateX(-50%)" },
    left:   { right: "calc(100% + 10px)", top: "50%", transform: "translateY(-50%)" },
  }[side] || {};
  return (
    <div style={{ position: "relative", display: "inline-flex" }}
      onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)}>
      {children}
      {show && text && (
        <div style={{
          position: "absolute", ...pos, zIndex: 9998, whiteSpace: "nowrap",
          background: "#060607", color: C.white, padding: "6px 10px", borderRadius: 5,
          fontSize: 13, fontWeight: 600, fontFamily: "'DM Sans', sans-serif",
          pointerEvents: "none", boxShadow: "0 4px 16px rgba(0,0,0,0.6)", border: `1px solid ${C.border}`,
        }}>{text}</div>
      )}
    </div>
  );
}

function Modal({ title, onClose, children, width = 480 }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.88)", zIndex: 8000, display: "flex", alignItems: "center", justifyContent: "center" }}
      onMouseDown={onClose}>
      <div style={{
        background: C.bgThird, borderRadius: 10, width, maxHeight: "85vh", overflow: "hidden",
        boxShadow: "0 32px 80px rgba(0,0,0,0.8)", border: `1px solid ${C.border}`,
        display: "flex", flexDirection: "column",
      }} onMouseDown={e => e.stopPropagation()}>
        <div style={{ padding: "22px 24px 0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 style={{ color: C.white, fontFamily: "'DM Sans', sans-serif", fontSize: 20, fontWeight: 700, margin: 0 }}>{title}</h2>
          <button onClick={onClose} style={{ background: "none", border: "none", color: C.textMuted, fontSize: 20, cursor: "pointer", padding: 4 }}
            onMouseEnter={e => e.target.style.color = C.white} onMouseLeave={e => e.target.style.color = C.textMuted}>✕</button>
        </div>
        <div style={{ padding: 24, overflowY: "auto", flex: 1 }}>{children}</div>
      </div>
    </div>
  );
}

function CtxMenu({ x, y, items, onClose }) {
  const ref = useRef();
  useEffect(() => {
    const fn = e => { if (!ref.current?.contains(e.target)) onClose(); };
    setTimeout(() => document.addEventListener("mousedown", fn), 10);
    return () => document.removeEventListener("mousedown", fn);
  }, [onClose]);
  return (
    <div ref={ref} style={{
      position: "fixed",
      top: Math.min(y, window.innerHeight - items.length * 40 - 20),
      left: Math.min(x, window.innerWidth - 220),
      zIndex: 9999, background: C.bgSecond, border: `1px solid ${C.border}`,
      borderRadius: 8, padding: "6px 0", minWidth: 200, boxShadow: "0 16px 48px rgba(0,0,0,0.7)",
    }}>
      {items.map((item, i) => item === "---"
        ? <div key={i} style={{ height: 1, background: C.border, margin: "4px 0" }} />
        : (
          <div key={i} onMouseDown={() => { item.fn?.(); onClose(); }} style={{
            padding: "8px 14px", cursor: "pointer", display: "flex", alignItems: "center", gap: 10,
            color: item.danger ? C.red : C.text, fontSize: 14, fontFamily: "'DM Sans', sans-serif",
            fontWeight: 500, borderRadius: 4, margin: "1px 4px",
          }}
            onMouseEnter={e => e.currentTarget.style.background = item.danger ? C.red + "22" : C.bgHover}
            onMouseLeave={e => e.currentTarget.style.background = "transparent"}
          >
            {item.icon && <span style={{ fontSize: 15 }}>{item.icon}</span>}
            {item.label}
          </div>
        )
      )}
    </div>
  );
}

function SettingsLayout({ tabs, activeTab, onTab, onClose, title, children }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.88)", zIndex: 8000, display: "flex" }}>
      <div style={{
        display: "flex", width: "100%", maxWidth: 900, margin: "auto",
        background: C.bgThird, borderRadius: 10, height: 640, overflow: "hidden",
        boxShadow: "0 32px 80px rgba(0,0,0,0.8)", border: `1px solid ${C.border}`,
      }}>
        <div style={{ width: 230, background: C.bgSecond, padding: "20px 8px", flexShrink: 0, overflowY: "auto" }}>
          <p style={{ color: C.textFaint, fontSize: 11, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", margin: "0 10px 6px", fontFamily: "'DM Mono', monospace" }}>{title}</p>
          {tabs.map((t, i) => t === "---"
            ? <div key={i} style={{ height: 1, background: C.border, margin: "6px 0" }} />
            : (
              <div key={t.id} onClick={() => onTab(t.id)} style={{
                padding: "9px 12px", borderRadius: 6, cursor: "pointer", marginBottom: 2,
                background: activeTab === t.id ? C.bgActive : "transparent",
                color: activeTab === t.id ? C.white : C.textMuted,
                fontSize: 14, fontFamily: "'DM Sans', sans-serif", fontWeight: 500, transition: "all 0.1s",
              }}
                onMouseEnter={e => { if (activeTab !== t.id) e.currentTarget.style.background = C.bgHover; }}
                onMouseLeave={e => { if (activeTab !== t.id) e.currentTarget.style.background = "transparent"; }}
              >{t.label}</div>
            )
          )}
          <div style={{ height: 1, background: C.border, margin: "6px 0" }} />
          <div onClick={onClose} style={{ padding: "9px 12px", borderRadius: 6, cursor: "pointer", color: C.red, fontSize: 14, fontFamily: "'DM Sans', sans-serif" }}>✕  Close</div>
        </div>
        <div style={{ flex: 1, padding: "32px 40px", overflowY: "auto" }}>{children}</div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// AUTH PAGE
// ─────────────────────────────────────────────────────────────────────────────
function AuthPage({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [username, setUsername] = useState("");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  const Inp = ({ val, set, placeholder, type = "text" }) => (
    <input value={val} onChange={e => set(e.target.value)} placeholder={placeholder} type={type} style={{
      display: "block", width: "100%", background: C.bg, border: `1px solid ${C.border}`,
      borderRadius: 6, padding: "11px 14px", color: C.text, fontSize: 15,
      fontFamily: "'DM Sans', sans-serif", outline: "none", boxSizing: "border-box", marginBottom: 12,
    }}
      onFocus={e => e.target.style.borderColor = C.accent}
      onBlur={e => e.target.style.borderColor = C.border}
    />
  );

  const wrap = async (fn) => {
    setErr(""); setLoading(true);
    try { await fn(); } catch (e) { setErr(e.message); }
    setLoading(false);
  };

  return (
    <div style={{ minHeight: "100vh", background: C.bg, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'DM Sans', sans-serif" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&family=DM+Mono:wght@400;500&display=swap');*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}::-webkit-scrollbar{width:4px}::-webkit-scrollbar-thumb{background:#1C1E24;border-radius:2px}input::placeholder,textarea::placeholder{color:#4E5058}@keyframes msgIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}@keyframes blink{0%,80%,100%{opacity:0}40%{opacity:1}}`}</style>
      <div style={{ position: "fixed", inset: 0, backgroundImage: `radial-gradient(circle at 20% 50%, ${C.accent}08 0%, transparent 50%), radial-gradient(circle at 80% 20%, ${C.pink}06 0%, transparent 40%)`, pointerEvents: "none" }} />
      <div style={{ background: C.bgSecond, borderRadius: 12, width: 420, padding: "40px 36px", boxShadow: "0 24px 80px rgba(0,0,0,0.8)", border: `1px solid ${C.border}`, position: "relative", zIndex: 1 }}>
        <div style={{ textAlign: "center", marginBottom: 28 }}>
          <div style={{ fontSize: 36, marginBottom: 8 }}>⚡</div>
          <h1 style={{ color: C.white, fontSize: 26, fontWeight: 700, margin: "0 0 6px" }}>Nexus</h1>
          <p style={{ color: C.textMuted, fontSize: 14, margin: 0 }}>
            {mode === "register" ? "Create your account" : mode === "phone" ? "Sign in with phone" : "Welcome back"}
          </p>
        </div>

        <div style={{ display: "flex", background: C.bg, borderRadius: 8, padding: 3, marginBottom: 24, gap: 2 }}>
          {[["login","Sign In"],["register","Register"],["phone","Phone"]].map(([m, label]) => (
            <button key={m} onClick={() => setMode(m)} style={{
              flex: 1, padding: "7px 0", borderRadius: 6, border: "none", cursor: "pointer",
              background: mode === m ? C.bgActive : "transparent",
              color: mode === m ? C.white : C.textMuted,
              fontSize: 13, fontWeight: 600, fontFamily: "'DM Sans', sans-serif", transition: "all 0.15s",
            }}>{label}</button>
          ))}
        </div>

        {mode !== "phone" ? (
          <>
            {mode === "register" && <Inp val={username} set={setUsername} placeholder="Username" />}
            <Inp val={email} set={setEmail} placeholder="Email address" type="email" />
            <Inp val={password} set={setPassword} placeholder="Password" type="password" />
            {err && <p style={{ color: C.red, fontSize: 13, marginBottom: 12 }}>{err}</p>}
            <button onClick={() => wrap(async () => {
              const user = mode === "register"
                ? await signUpEmail(email, password, username)
                : await signInEmail(email, password);
              if (user) { const p = await getProfile(user.id); onLogin({ ...user, profile: p }); }
            })} disabled={loading} style={{
              width: "100%", background: C.accent, color: "#fff", border: "none",
              borderRadius: 6, padding: "12px 0", fontSize: 15, fontWeight: 600,
              cursor: "pointer", fontFamily: "'DM Sans', sans-serif", marginBottom: 12,
              opacity: loading ? 0.7 : 1,
            }}>{loading ? "..." : mode === "register" ? "Create Account" : "Sign In"}</button>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
              <div style={{ flex: 1, height: 1, background: C.border }} />
              <span style={{ color: C.textFaint, fontSize: 12 }}>or</span>
              <div style={{ flex: 1, height: 1, background: C.border }} />
            </div>
            <button onClick={() => wrap(signInGithub)} style={{
              width: "100%", background: "#24292E", color: "#fff", border: `1px solid ${C.border}`,
              borderRadius: 6, padding: "11px 0", fontSize: 14, fontWeight: 600,
              cursor: "pointer", fontFamily: "'DM Sans', sans-serif",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
            }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z"/></svg>
              Continue with GitHub
            </button>
          </>
        ) : (
          <>
            {!otpSent ? (
              <>
                <Inp val={phone} set={setPhone} placeholder="+91 98765 43210" type="tel" />
                {err && <p style={{ color: C.red, fontSize: 13, marginBottom: 12 }}>{err}</p>}
                <button onClick={() => wrap(async () => { await signInPhone(phone); setOtpSent(true); })} disabled={loading} style={{ width: "100%", background: C.accent, color: "#fff", border: "none", borderRadius: 6, padding: "12px 0", fontSize: 15, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                  {loading ? "Sending..." : "Send OTP"}
                </button>
              </>
            ) : (
              <>
                <p style={{ color: C.textMuted, fontSize: 14, marginBottom: 12 }}>Code sent to {phone}</p>
                <Inp val={otp} set={setOtp} placeholder="123456" type="number" />
                {err && <p style={{ color: C.red, fontSize: 13, marginBottom: 12 }}>{err}</p>}
                <button onClick={() => wrap(async () => {
                  const user = await verifyPhoneOTP(phone, otp);
                  if (user) { const p = await getProfile(user.id); onLogin({ ...user, profile: p }); }
                })} disabled={loading} style={{ width: "100%", background: C.green, color: "#fff", border: "none", borderRadius: 6, padding: "12px 0", fontSize: 15, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
                  {loading ? "Verifying..." : "Verify OTP"}
                </button>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// USER SETTINGS
// ─────────────────────────────────────────────────────────────────────────────
function UserSettings({ user, profile, onClose, onProfileUpdate }) {
  const [tab, setTab] = useState("account");
  const [displayName, setDisplayName] = useState(profile?.display_name || "");
  const [bio, setBio] = useState(profile?.bio || "");
  const [status, setStatus] = useState(profile?.status || "online");
  const [saving, setSaving] = useState(false);

  const save = async (updates) => {
    setSaving(true);
    try {
      await updateProfile(user.id, updates);
      onProfileUpdate({ ...profile, ...updates });
    } catch (e) { alert(e.message); }
    setSaving(false);
  };

  const Label = ({ children }) => (
    <p style={{ color: C.textFaint, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, margin: "0 0 6px", fontFamily: "'DM Mono', monospace" }}>{children}</p>
  );
  const Inp = ({ val, set }) => (
    <input value={val} onChange={e => set(e.target.value)} style={{ display: "block", width: "100%", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "10px 12px", color: C.text, fontSize: 14, fontFamily: "'DM Sans', sans-serif", outline: "none", boxSizing: "border-box", marginBottom: 18 }}
      onFocus={e => e.target.style.borderColor = C.accent} onBlur={e => e.target.style.borderColor = C.border} />
  );

  const tabs = [
    { id: "account", label: "My Account" },
    { id: "profile", label: "Profile" },
    "---",
    { id: "privacy", label: "Privacy & Safety" },
    { id: "notifications", label: "Notifications" },
    { id: "appearance", label: "Appearance" },
  ];

  return (
    <SettingsLayout tabs={tabs} activeTab={tab} onTab={setTab} onClose={onClose} title="User Settings">
      {tab === "account" && (
        <div>
          <div style={{ background: C.bgSecond, borderRadius: 10, padding: 20, marginBottom: 24, display: "flex", gap: 16, alignItems: "center" }}>
            <Avatar name={profile?.display_name} color={profile?.avatar_color} url={profile?.avatar_url} size={72} status={status} />
            <div>
              <h3 style={{ color: C.white, fontFamily: "'DM Sans', sans-serif", margin: "0 0 4px", fontSize: 20, fontWeight: 700 }}>{profile?.display_name}</h3>
              <p style={{ color: C.textMuted, margin: 0, fontSize: 14, fontFamily: "'DM Sans', sans-serif" }}>@{profile?.username}</p>
            </div>
          </div>
          <Label>Display Name</Label>
          <Inp val={displayName} set={setDisplayName} />
          <Label>Status</Label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 24 }}>
            {[["online","Online"],["idle","Idle"],["dnd","Do Not Disturb"],["offline","Invisible"]].map(([s, label]) => (
              <div key={s} onClick={() => setStatus(s)} style={{ padding: "10px 14px", borderRadius: 8, cursor: "pointer", display: "flex", alignItems: "center", gap: 10, background: status === s ? C.bgActive : C.bgSecond, border: `2px solid ${status === s ? C.accent : "transparent"}`, transition: "all 0.15s" }}>
                <div style={{ width: 10, height: 10, borderRadius: "50%", background: statusColor(s), flexShrink: 0 }} />
                <span style={{ color: C.text, fontSize: 14, fontFamily: "'DM Sans', sans-serif" }}>{label}</span>
              </div>
            ))}
          </div>
          <button onClick={() => save({ display_name: displayName, status })} disabled={saving} style={{ background: C.accent, color: "#fff", border: "none", borderRadius: 6, padding: "10px 24px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
            {saving ? "Saving..." : "Save Changes"}
          </button>
          <button onClick={() => { signOut(); }} style={{ marginLeft: 12, background: "none", border: `1px solid ${C.red}`, color: C.red, borderRadius: 6, padding: "10px 24px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
            Sign Out
          </button>
        </div>
      )}
      {tab === "profile" && (
        <div>
          <Label>About Me</Label>
          <textarea value={bio} onChange={e => setBio(e.target.value)} rows={4} style={{ display: "block", width: "100%", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "10px 12px", color: C.text, fontSize: 14, fontFamily: "'DM Sans', sans-serif", outline: "none", resize: "vertical", boxSizing: "border-box", marginBottom: 20 }} />
          <button onClick={() => save({ bio })} disabled={saving} style={{ background: C.accent, color: "#fff", border: "none", borderRadius: 6, padding: "10px 24px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      )}
      {!["account","profile"].includes(tab) && (
        <div style={{ textAlign: "center", paddingTop: 60, color: C.textMuted, fontFamily: "'DM Sans', sans-serif" }}>
          <div style={{ fontSize: 48, marginBottom: 12 }}>🔧</div>
          <h3 style={{ color: C.white, marginBottom: 8 }}>Coming soon</h3>
        </div>
      )}
    </SettingsLayout>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SERVER SETTINGS
// ─────────────────────────────────────────────────────────────────────────────
function ServerSettings({ server, onClose, onUpdate }) {
  const [tab, setTab] = useState("overview");
  const [name, setName] = useState(server.name);
  const [color, setColor] = useState(server.icon_color || "#5865F2");
  const [saving, setSaving] = useState(false);
  const COLORS = ["#5865F2","#ED4245","#3BA55D","#FAA61A","#EB459E","#FF7E1C","#00B0F4","#9B59B6"];

  const save = async () => {
    setSaving(true);
    try {
      await supabase.from("servers").update({ name, icon_color: color }).eq("id", server.id);
      onUpdate({ ...server, name, icon_color: color });
      onClose();
    } catch (e) { alert(e.message); }
    setSaving(false);
  };

  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "roles", label: "Roles" },
    { id: "members", label: "Members" },
    "---",
    { id: "invites", label: "Invites" },
    { id: "bans", label: "Bans" },
  ];

  return (
    <SettingsLayout tabs={tabs} activeTab={tab} onTab={setTab} onClose={onClose} title={server.name}>
      {tab === "overview" && (
        <div>
          <h3 style={{ color: C.white, fontFamily: "'DM Sans', sans-serif", marginBottom: 20 }}>Server Overview</h3>
          <div style={{ display: "flex", gap: 24, alignItems: "flex-start", marginBottom: 24 }}>
            <div style={{ width: 80, height: 80, borderRadius: 24, background: color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 30, fontWeight: 700, color: "#fff", fontFamily: "'DM Sans', sans-serif", flexShrink: 0 }}>
              {name.slice(0, 2).toUpperCase()}
            </div>
            <div style={{ flex: 1 }}>
              <p style={{ color: C.textFaint, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, margin: "0 0 6px", fontFamily: "'DM Mono', monospace" }}>Server Name</p>
              <input value={name} onChange={e => setName(e.target.value)} style={{ display: "block", width: "100%", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "10px 12px", color: C.text, fontSize: 14, fontFamily: "'DM Sans', sans-serif", outline: "none", boxSizing: "border-box" }} />
            </div>
          </div>
          <p style={{ color: C.textFaint, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, margin: "0 0 10px", fontFamily: "'DM Mono', monospace" }}>Server Color</p>
          <div style={{ display: "flex", gap: 10, marginBottom: 24, flexWrap: "wrap" }}>
            {COLORS.map(c => <div key={c} onClick={() => setColor(c)} style={{ width: 36, height: 36, borderRadius: "50%", background: c, cursor: "pointer", border: color === c ? `3px solid ${C.white}` : "3px solid transparent", transition: "all 0.15s" }} />)}
          </div>
          <button onClick={save} disabled={saving} style={{ background: C.accent, color: "#fff", border: "none", borderRadius: 6, padding: "10px 24px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      )}
      {tab !== "overview" && (
        <div style={{ textAlign: "center", paddingTop: 60, color: C.textMuted, fontFamily: "'DM Sans', sans-serif" }}>
          <div style={{ fontSize: 48, marginBottom: 12 }}>🔧</div>
          <h3 style={{ color: C.white, marginBottom: 8 }}>Coming soon</h3>
        </div>
      )}
    </SettingsLayout>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ADD FRIEND MODAL
// ─────────────────────────────────────────────────────────────────────────────
function AddFriendModal({ currentUid, onClose }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [sent, setSent] = useState({});

  useEffect(() => {
    if (query.length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      const users = await searchUsers(query);
      setResults(users.filter(u => u.id !== currentUid));
    }, 300);
    return () => clearTimeout(t);
  }, [query, currentUid]);

  return (
    <Modal title="Add Friend" onClose={onClose}>
      <p style={{ color: C.textMuted, fontSize: 14, fontFamily: "'DM Sans', sans-serif", marginBottom: 16 }}>Search by username to send a friend request.</p>
      <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Enter a username..." style={{ width: "100%", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "11px 14px", color: C.text, fontSize: 14, fontFamily: "'DM Sans', sans-serif", outline: "none", boxSizing: "border-box", marginBottom: 16 }}
        onFocus={e => e.target.style.borderColor = C.accent} onBlur={e => e.target.style.borderColor = C.border} />
      {results.map(u => (
        <div key={u.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 8, marginBottom: 4, background: C.bgSecond }}>
          <Avatar name={u.display_name} color={u.avatar_color} size={40} />
          <div style={{ flex: 1 }}>
            <div style={{ color: C.white, fontWeight: 600, fontSize: 14, fontFamily: "'DM Sans', sans-serif" }}>{u.display_name}</div>
            <div style={{ color: C.textMuted, fontSize: 12, fontFamily: "'DM Sans', sans-serif" }}>@{u.username}</div>
          </div>
          <button onClick={async () => {
            try { await sendFriendRequest(currentUid, u.id); setSent(s => ({ ...s, [u.id]: true })); } catch (e) { alert(e.message); }
          }} disabled={sent[u.id]} style={{ background: sent[u.id] ? C.green : C.accent, color: "#fff", border: "none", borderRadius: 6, padding: "7px 14px", fontSize: 13, fontWeight: 600, cursor: sent[u.id] ? "default" : "pointer", fontFamily: "'DM Sans', sans-serif" }}>
            {sent[u.id] ? "✓ Sent" : "Add"}
          </button>
        </div>
      ))}
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MESSAGE INPUT
// ─────────────────────────────────────────────────────────────────────────────
const EMOJIS = ["😀","😂","❤️","🔥","👍","🎉","🤔","😎","🚀","💯","✅","⭐","💪","🙏","😍","🤣","😭","🥰","😤","🎊"];

function MessageInput({ placeholder, onSend, onTyping }) {
  const [val, setVal] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);
  const inputRef = useRef();

  const send = () => {
    if (val.trim()) { onSend(val.trim()); setVal(""); setShowEmoji(false); onTyping?.(false); }
  };

  return (
    <div style={{ padding: "0 16px 20px", position: "relative" }}>
      {showEmoji && (
        <div style={{ position: "absolute", bottom: "calc(100% - 8px)", right: 24, background: C.bgSecond, border: `1px solid ${C.border}`, borderRadius: 10, padding: 12, display: "flex", flexWrap: "wrap", gap: 6, width: 256, boxShadow: "0 12px 32px rgba(0,0,0,0.6)", zIndex: 100 }}>
          {EMOJIS.map(e => (
            <span key={e} onClick={() => { setVal(v => v + e); inputRef.current?.focus(); setShowEmoji(false); }} style={{ fontSize: 22, cursor: "pointer", padding: 5, borderRadius: 6, transition: "background 0.1s" }}
              onMouseEnter={ev => ev.target.style.background = C.bgHover}
              onMouseLeave={ev => ev.target.style.background = "transparent"}
            >{e}</span>
          ))}
        </div>
      )}
      <div style={{ background: C.bgThird, borderRadius: 10, display: "flex", alignItems: "center", gap: 4, padding: "0 8px 0 14px", border: `1px solid ${C.border}` }}>
        <button style={{ background: "none", border: "none", color: C.textMuted, fontSize: 22, cursor: "pointer", padding: "0 4px", flexShrink: 0, transition: "color 0.12s" }}
          onMouseEnter={e => e.target.style.color = C.accent} onMouseLeave={e => e.target.style.color = C.textMuted}>+</button>
        <input ref={inputRef} value={val} onChange={e => { setVal(e.target.value); onTyping?.(e.target.value.length > 0); }}
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder={placeholder}
          style={{ flex: 1, background: "none", border: "none", color: C.text, fontSize: 15, outline: "none", padding: "13px 0", fontFamily: "'DM Sans', sans-serif" }}
        />
        <IconBtn icon="😊" title="Emoji" onClick={() => setShowEmoji(s => !s)} active={showEmoji} />
        {val.trim() && (
          <button onClick={send} style={{ background: C.accent, border: "none", color: "#fff", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 14, fontWeight: 700, fontFamily: "'DM Sans', sans-serif", transition: "background 0.15s" }}
            onMouseEnter={e => e.target.style.background = C.accentHov}
            onMouseLeave={e => e.target.style.background = C.accent}
          >↑</button>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MESSAGE BUBBLE
// ─────────────────────────────────────────────────────────────────────────────
function MessageBubble({ msg, currentUid, onReact, onDelete, onEdit }) {
  const [hov, setHov] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editVal, setEditVal] = useState(msg.content);
  const [ctxMenu, setCtxMenu] = useState(null);
  const isMe = msg.author_id === currentUid;
  const author = msg.profiles;
  const authorName = author?.display_name || "Deleted User";
  const authorColor = author?.avatar_color || C.accent;

  const saveEdit = async () => {
    if (editVal.trim() && editVal !== msg.content) await onEdit(msg.id, editVal.trim());
    setEditing(false);
  };

  return (
    <div onMouseEnter={() => setHov(true)} onMouseLeave={() => { setHov(false); setCtxMenu(null); }}
      onContextMenu={e => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY }); }}
      style={{ padding: msg.grouped ? "2px 16px 2px 72px" : "10px 16px 4px", display: "flex", gap: 14, position: "relative", background: hov ? C.bgHover + "50" : "transparent", transition: "background 0.1s" }}>
      {ctxMenu && (
        <CtxMenu x={ctxMenu.x} y={ctxMenu.y} onClose={() => setCtxMenu(null)} items={[
          { label: "Add Reaction", icon: "😊", fn: () => onReact(msg.id, "👍") },
          ...(isMe ? [{ label: "Edit Message", icon: "✏️", fn: () => setEditing(true) }] : []),
          { label: "Copy Text", icon: "📋", fn: () => navigator.clipboard.writeText(msg.content) },
          "---",
          { label: isMe ? "Delete Message" : "Report", icon: "🗑️", danger: true, fn: () => isMe && onDelete(msg.id) },
        ]} />
      )}
      {!msg.grouped && <Avatar name={authorName} color={authorColor} url={author?.avatar_url} size={40} />}
      <div style={{ flex: 1, minWidth: 0 }}>
        {!msg.grouped && (
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 3 }}>
            <span style={{ color: isMe ? "#B9BFFE" : C.white, fontWeight: 600, fontSize: 15, fontFamily: "'DM Sans', sans-serif" }}>{authorName}</span>
            <span style={{ color: C.textFaint, fontSize: 11, fontFamily: "'DM Mono', monospace" }}>{timeStr(msg.created_at)}</span>
            {msg.edited_at && <span style={{ color: C.textFaint, fontSize: 11 }}>(edited)</span>}
          </div>
        )}
        {editing ? (
          <div style={{ marginTop: 4 }}>
            <input value={editVal} onChange={e => setEditVal(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") saveEdit(); if (e.key === "Escape") setEditing(false); }}
              autoFocus style={{ width: "100%", background: C.bg, border: `1px solid ${C.accent}`, borderRadius: 6, padding: "8px 12px", color: C.text, fontSize: 15, fontFamily: "'DM Sans', sans-serif", outline: "none", boxSizing: "border-box" }} />
            <p style={{ color: C.textFaint, fontSize: 12, marginTop: 4, fontFamily: "'DM Sans', sans-serif" }}>Enter to save · Esc to cancel</p>
          </div>
        ) : (
          <div style={{ color: C.text, fontSize: 15, lineHeight: 1.55, fontFamily: "'DM Sans', sans-serif", wordBreak: "break-word" }}>{msg.content}</div>
        )}
        {/* Reactions */}
        {msg.reactionMap && Object.keys(msg.reactionMap).length > 0 && (
          <div style={{ display: "flex", gap: 5, marginTop: 5, flexWrap: "wrap" }}>
            {Object.entries(msg.reactionMap).filter(([, users]) => users.length > 0).map(([emoji, users]) => (
              <div key={emoji} onClick={() => onReact(msg.id, emoji)} style={{
                background: users.includes(currentUid) ? C.accent + "33" : C.bgSecond,
                border: `1px solid ${users.includes(currentUid) ? C.accent + "88" : C.border}`,
                borderRadius: 12, padding: "2px 8px", display: "flex", alignItems: "center", gap: 5,
                cursor: "pointer", fontSize: 13, color: C.text, fontFamily: "'DM Sans', sans-serif", fontWeight: 600,
              }}>
                <span>{emoji}</span><span>{users.length}</span>
              </div>
            ))}
          </div>
        )}
        {/* Read receipt */}
        {isMe && msg.read_by && msg.read_by.filter(u => u !== currentUid).length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 3 }}>
            <span style={{ color: C.accent, fontSize: 11 }}>✓✓</span>
            <span style={{ color: C.textFaint, fontSize: 11, fontFamily: "'DM Mono', monospace" }}>Read</span>
          </div>
        )}
      </div>
      {/* Hover actions */}
      {hov && !editing && (
        <div style={{ position: "absolute", right: 14, top: 8, display: "flex", gap: 3 }}>
          {["😊","👍","🔥","❤️"].map(e => (
            <button key={e} onClick={() => onReact(msg.id, e)} style={{ background: C.bgSecond, border: `1px solid ${C.border}`, color: C.text, borderRadius: 6, width: 30, height: 28, cursor: "pointer", fontSize: 14 }}
              onMouseEnter={ev => ev.currentTarget.style.background = C.bgHover}
              onMouseLeave={ev => ev.currentTarget.style.background = C.bgSecond}
            >{e}</button>
          ))}
          <button onClick={e => setCtxMenu({ x: e.clientX, y: e.clientY })} style={{ background: C.bgSecond, border: `1px solid ${C.border}`, color: C.textMuted, borderRadius: 6, width: 30, height: 28, cursor: "pointer", fontSize: 14 }}>⋯</button>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN APP
// ─────────────────────────────────────────────────────────────────────────────
export default function NexusApp() {
  const [authUser, setAuthUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authed, setAuthed] = useState(false);
  const [loading, setLoading] = useState(true);

  const [servers, setServers] = useState([]);
  const [selectedServer, setSelectedServer] = useState(null);
  const [channels, setChannelsList] = useState([]);
  const [selectedChannel, setSelectedChannel] = useState(null);
  const [selectedDM, setSelectedDM] = useState(null);
  const [dmChannelId, setDmChannelId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [members, setMembers] = useState([]);
  const [friends, setFriends] = useState([]);

  const [voiceCh, setVoiceCh] = useState(null);
  const [typingUsers, setTypingUsers] = useState([]);
  const [typingTimer, setTypingTimer] = useState(null);
  const [collapsedCats, setCollapsedCats] = useState({});
  const [showMemberList, setShowMemberList] = useState(true);
  const [showUserSettings, setShowUserSettings] = useState(false);
  const [showServerSettings, setShowServerSettings] = useState(false);
  const [showCreateServer, setShowCreateServer] = useState(false);
  const [showAddFriend, setShowAddFriend] = useState(false);
  const [serverCtx, setServerCtx] = useState(null);
  const [channelCtx, setChannelCtx] = useState(null);
  const bottomRef = useRef();

  // ── Auth listener ─────────────────────────────────────────────────────────
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (session?.user) {
        setAuthUser(session.user);
        const p = await getProfile(session.user.id);
        setProfile(p);
        setAuthed(true);
        updatePresence(session.user.id, "online");
      } else {
        setAuthUser(null); setProfile(null); setAuthed(false);
      }
      setLoading(false);
    });
    return () => subscription.unsubscribe();
  }, []);

  // ── Load servers ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!authUser) return;
    getUserServers(authUser.id).then(s => {
      setServers(s);
      if (s.length > 0 && !selectedServer) setSelectedServer(s[0].id);
    });
    getFriends(authUser.id).then(setFriends);
  }, [authUser]);

  // ── Load channels when server changes ────────────────────────────────────
  useEffect(() => {
    if (!selectedServer) return;
    getChannels(selectedServer).then(chs => {
      setChannelsList(chs);
      const first = chs.find(c => c.type === "text");
      if (first) setSelectedChannel(first.id);
    });
    getServerMembers(selectedServer).then(setMembers);
  }, [selectedServer]);

  // ── Load messages + realtime subscription ────────────────────────────────
  useEffect(() => {
    if (!selectedChannel) return;
    setMessages([]);
    getMessages(selectedChannel).then(setMessages);

    const sub = supabase
      .channel(`messages:${selectedChannel}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: `channel_id=eq.${selectedChannel}` },
        async (payload) => {
          if (payload.eventType === "INSERT") {
            // Fetch full message with joins
            const { data } = await supabase
              .from("messages")
              .select("*, profiles(id,display_name,avatar_color,avatar_url), reactions(id,emoji,user_id)")
              .eq("id", payload.new.id).single();
            if (data) {
              setMessages(prev => {
                const last = prev[prev.length - 1];
                const grouped = last && last.author_id === data.author_id && new Date(data.created_at) - new Date(last.created_at) < 300000;
                const reactionMap = {};
                (data.reactions || []).forEach(r => { if (!reactionMap[r.emoji]) reactionMap[r.emoji] = []; reactionMap[r.emoji].push(r.user_id); });
                return [...prev, { ...data, grouped, reactionMap }];
              });
            }
          } else if (payload.eventType === "DELETE") {
            setMessages(prev => prev.filter(m => m.id !== payload.old.id));
          } else if (payload.eventType === "UPDATE") {
            setMessages(prev => prev.map(m => m.id === payload.new.id ? { ...m, ...payload.new } : m));
          }
        }
      )
      .subscribe();

    // Reactions realtime
    const reactionSub = supabase
      .channel(`reactions:${selectedChannel}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "reactions" },
        async () => {
          // Reload messages to get fresh reactions
          const fresh = await getMessages(selectedChannel);
          setMessages(fresh);
        }
      )
      .subscribe();

    // Typing indicators realtime
    const typingSub = supabase
      .channel(`typing:${selectedChannel}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "typing_indicators", filter: `channel_id=eq.${selectedChannel}` },
        async () => {
          const { data } = await supabase
            .from("typing_indicators")
            .select("*")
            .eq("channel_id", selectedChannel)
            .neq("user_id", authUser?.id)
            .gt("updated_at", new Date(Date.now() - 5000).toISOString());
          setTypingUsers((data || []).map(t => t.display_name));
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(sub);
      supabase.removeChannel(reactionSub);
      supabase.removeChannel(typingSub);
    };
  }, [selectedChannel, authUser]);

  // ── DM messages + realtime ────────────────────────────────────────────────
  useEffect(() => {
    if (!dmChannelId) return;
    setMessages([]);
    getDMMessages(dmChannelId).then(setMessages);

    const sub = supabase
      .channel(`dm:${dmChannelId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "direct_messages", filter: `dm_channel_id=eq.${dmChannelId}` },
        async (payload) => {
          const { data } = await supabase
            .from("direct_messages")
            .select("*, profiles(id,display_name,avatar_color)")
            .eq("id", payload.new.id).single();
          if (data) {
            setMessages(prev => {
              const last = prev[prev.length - 1];
              const grouped = last && last.author_id === data.author_id && new Date(data.created_at) - new Date(last.created_at) < 300000;
              return [...prev, { ...data, grouped, reactionMap: {} }];
            });
          }
        }
      )
      .subscribe();

    return () => supabase.removeChannel(sub);
  }, [dmChannelId]);

  // ── Scroll to bottom ──────────────────────────────────────────────────────
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages.length]);

  // ── Actions ───────────────────────────────────────────────────────────────
  const handleSend = async (content) => {
    if (!authUser) return;
    if (selectedDM && dmChannelId) {
      await sendDM(dmChannelId, authUser.id, content);
    } else if (selectedChannel) {
      await sendMessage(selectedChannel, authUser.id, content);
    }
  };

  const handleReact = async (msgId, emoji) => {
    if (!authUser) return;
    await toggleReaction(msgId, authUser.id, emoji);
  };

  const handleDelete = async (msgId) => {
    await deleteMessage(msgId);
  };

  const handleEdit = async (msgId, content) => {
    await editMessage(msgId, content);
  };

  const handleTyping = (isTyping) => {
    if (!authUser || !selectedChannel) return;
    if (typingTimer) clearTimeout(typingTimer);
    setTyping(selectedChannel, authUser.id, profile?.display_name || "Someone", isTyping);
    if (isTyping) {
      const t = setTimeout(() => setTyping(selectedChannel, authUser.id, profile?.display_name || "Someone", false), 3000);
      setTypingTimer(t);
    }
  };

  const handleOpenDM = async (friend) => {
    setSelectedDM(friend);
    setSelectedChannel(null);
    setSelectedServer("home");
    const chanId = await getOrCreateDM(authUser.id, friend.id);
    setDmChannelId(chanId);
  };

  const handleCreateServer = async (name, iconColor) => {
    const server = await createServer(authUser.id, name, iconColor);
    setServers(s => [...s, server]);
    setSelectedServer(server.id);
  };

  const selectChannel = (ch) => {
    if (ch.type === "voice") { setVoiceCh(ch); return; }
    setSelectedChannel(ch.id);
    setSelectedDM(null);
    setDmChannelId(null);
  };

  const channelsByCategory = channels.reduce((acc, ch) => {
    if (!acc[ch.category]) acc[ch.category] = [];
    acc[ch.category].push(ch);
    return acc;
  }, {});

  const curServer = servers.find(s => s.id === selectedServer);
  const curChannel = channels.find(c => c.id === selectedChannel);

  if (loading) return (
    <div style={{ height: "100vh", background: C.bg, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ color: C.textMuted, fontFamily: "'DM Sans', sans-serif", fontSize: 16 }}>Loading...</div>
    </div>
  );

  if (!authed) return <AuthPage onLogin={({ profile: p, ...u }) => { setAuthUser(u); setProfile(p); setAuthed(true); }} />;

  return (
    <div style={{ display: "flex", height: "100vh", width: "100vw", background: C.bg, overflow: "hidden" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&family=DM+Mono:wght@400;500&display=swap');*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}::-webkit-scrollbar{width:4px}::-webkit-scrollbar-thumb{background:#1C1E24;border-radius:2px}input::placeholder,textarea::placeholder{color:#4E5058}@keyframes msgIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}@keyframes blink{0%,80%,100%{opacity:0}40%{opacity:1}}`}</style>

      {/* ── SERVER RAIL ── */}
      <div style={{ width: 70, background: C.bgSecond, display: "flex", flexDirection: "column", alignItems: "center", padding: "10px 0 12px", gap: 6, overflowY: "auto", flexShrink: 0, borderRight: `1px solid ${C.border}` }}>
        <Tip text="Home" side="right">
          <div onClick={() => { setSelectedServer("home"); setSelectedChannel(null); setSelectedDM(null); }} style={{ width: 48, height: 48, borderRadius: selectedServer === "home" ? 16 : "50%", background: selectedServer === "home" ? C.accent : C.bgThird, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: 22, transition: "all 0.2s" }}
            onMouseEnter={e => { e.currentTarget.style.borderRadius = "16px"; if (selectedServer !== "home") e.currentTarget.style.background = C.accent; }}
            onMouseLeave={e => { e.currentTarget.style.borderRadius = selectedServer === "home" ? "16px" : "50%"; if (selectedServer !== "home") e.currentTarget.style.background = C.bgThird; }}
          >🏠</div>
        </Tip>
        <div style={{ width: 34, height: 2, background: C.border, borderRadius: 1 }} />
        {servers.map(s => (
          <Tip key={s.id} text={s.name} side="right">
            <div onContextMenu={e => { e.preventDefault(); setServerCtx({ x: e.clientX, y: e.clientY, server: s }); }}>
              <div onClick={() => { setSelectedServer(s.id); setSelectedDM(null); }} style={{ width: 48, height: 48, borderRadius: selectedServer === s.id ? 16 : "50%", background: s.icon_color || C.accent, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: 16, fontWeight: 700, color: "#fff", fontFamily: "'DM Sans', sans-serif", transition: "all 0.2s" }}
                onMouseEnter={e => e.currentTarget.style.borderRadius = "16px"}
                onMouseLeave={e => { if (selectedServer !== s.id) e.currentTarget.style.borderRadius = "50%"; }}
              >{s.name.slice(0, 2).toUpperCase()}</div>
            </div>
          </Tip>
        ))}
        <Tip text="Add a Server" side="right">
          <div onClick={() => setShowCreateServer(true)} style={{ width: 48, height: 48, borderRadius: "50%", background: C.bgThird, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: 22, color: C.green, transition: "all 0.2s" }}
            onMouseEnter={e => { e.currentTarget.style.borderRadius = "16px"; e.currentTarget.style.background = C.green; e.currentTarget.style.color = "#fff"; }}
            onMouseLeave={e => { e.currentTarget.style.borderRadius = "50%"; e.currentTarget.style.background = C.bgThird; e.currentTarget.style.color = C.green; }}
          >+</div>
        </Tip>
      </div>

      {/* ── CHANNEL SIDEBAR ── */}
      <div style={{ width: 242, background: C.bgSecond, display: "flex", flexDirection: "column", flexShrink: 0, borderRight: `1px solid ${C.border}` }}>
        {selectedServer === "home" ? (
          <div style={{ padding: "12px 10px 8px" }}>
            <input placeholder="Find a conversation" style={{ width: "100%", background: C.bg, border: "none", borderRadius: 6, padding: "7px 12px", color: C.text, fontSize: 13, outline: "none", fontFamily: "'DM Sans', sans-serif", boxSizing: "border-box" }} />
          </div>
        ) : (
          <div onClick={() => setShowServerSettings(true)} style={{ padding: "14px 16px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer", transition: "background 0.12s" }}
            onMouseEnter={e => e.currentTarget.style.background = C.bgHover}
            onMouseLeave={e => e.currentTarget.style.background = "transparent"}
          >
            <span style={{ color: C.white, fontWeight: 700, fontSize: 15, fontFamily: "'DM Sans', sans-serif" }}>{curServer?.name}</span>
            <span style={{ color: C.textMuted }}>⌄</span>
          </div>
        )}

        <div style={{ flex: 1, overflowY: "auto", padding: "8px 0" }}>
          {selectedServer === "home" ? (
            <>
              <div style={{ padding: "8px 12px 4px 14px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ color: C.textFaint, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, fontFamily: "'DM Mono', monospace" }}>Direct Messages</span>
                <Tip text="Add Friend" side="top">
                  <span onClick={() => setShowAddFriend(true)} style={{ color: C.textMuted, fontSize: 18, cursor: "pointer" }}>+</span>
                </Tip>
              </div>
              {friends.map(f => (
                <div key={f.id} onClick={() => handleOpenDM(f)} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 12px", borderRadius: 6, cursor: "pointer", margin: "1px 8px", background: selectedDM?.id === f.id ? C.bgActive : "transparent", transition: "background 0.1s" }}
                  onMouseEnter={e => { if (selectedDM?.id !== f.id) e.currentTarget.style.background = C.bgHover; }}
                  onMouseLeave={e => { if (selectedDM?.id !== f.id) e.currentTarget.style.background = "transparent"; }}
                >
                  <Avatar name={f.display_name} color={f.avatar_color} size={32} status={f.status} />
                  <span style={{ color: selectedDM?.id === f.id ? C.white : C.textMuted, fontSize: 14, fontWeight: 500, fontFamily: "'DM Sans', sans-serif" }}>{f.display_name}</span>
                </div>
              ))}
              {friends.length === 0 && (
                <div style={{ padding: "24px 16px", textAlign: "center" }}>
                  <div style={{ color: C.textFaint, fontSize: 13, fontFamily: "'DM Sans', sans-serif", marginBottom: 10 }}>No friends yet</div>
                  <button onClick={() => setShowAddFriend(true)} style={{ background: C.accent, color: "#fff", border: "none", borderRadius: 6, padding: "8px 16px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>Add Friends</button>
                </div>
              )}
            </>
          ) : (
            Object.entries(channelsByCategory).map(([cat, chs]) => (
              <div key={cat}>
                <div onClick={() => setCollapsedCats(c => ({ ...c, [cat]: !c[cat] }))} style={{ display: "flex", alignItems: "center", gap: 5, padding: "8px 8px 4px 14px", cursor: "pointer", color: C.textMuted }}
                  onMouseEnter={e => e.currentTarget.style.color = C.text}
                  onMouseLeave={e => e.currentTarget.style.color = C.textMuted}
                >
                  <span style={{ fontSize: 10, transform: collapsedCats[cat] ? "rotate(-90deg)" : "rotate(0)", display: "inline-block", transition: "transform 0.15s" }}>▼</span>
                  <span style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.8, fontFamily: "'DM Mono', monospace" }}>{cat}</span>
                  <span style={{ marginLeft: "auto", fontSize: 16 }}>+</span>
                </div>
                {!collapsedCats[cat] && chs.map(ch => {
                  const isActive = selectedChannel === ch.id;
                  return (
                    <div key={ch.id}
                      onClick={() => selectChannel(ch)}
                      onContextMenu={e => { e.preventDefault(); setChannelCtx({ x: e.clientX, y: e.clientY, ch }); }}
                      style={{ display: "flex", alignItems: "center", gap: 7, padding: "7px 8px 7px 16px", borderRadius: 6, cursor: "pointer", margin: "1px 8px", background: isActive ? C.bgActive : "transparent", transition: "background 0.1s" }}
                      onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = C.bgHover; }}
                      onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = "transparent"; }}
                    >
                      <span style={{ color: isActive ? C.textMuted : C.textFaint, fontSize: 17 }}>{ch.type === "voice" ? "🔊" : "#"}</span>
                      <span style={{ color: isActive ? C.white : C.textMuted, fontSize: 15, fontWeight: 500, fontFamily: "'DM Sans', sans-serif", flex: 1 }}>{ch.name}</span>
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Voice panel */}
        {voiceCh && (
          <div style={{ background: C.bgThird, padding: "10px 12px", borderTop: `1px solid ${C.border}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ color: C.green, fontSize: 11, fontWeight: 700, fontFamily: "'DM Mono', monospace" }}>● VOICE CONNECTED</div>
                <div style={{ color: C.textMuted, fontSize: 12, fontFamily: "'DM Sans', sans-serif" }}>🔊 {voiceCh.name}</div>
              </div>
              <button onClick={() => setVoiceCh(null)} style={{ background: C.red + "22", border: `1px solid ${C.red}44`, color: C.red, width: 28, height: 28, borderRadius: 6, cursor: "pointer", fontSize: 12 }}>✕</button>
            </div>
          </div>
        )}

        {/* User panel */}
        <div style={{ background: C.bg, padding: "8px 10px", display: "flex", alignItems: "center", gap: 8, borderTop: `1px solid ${C.border}` }}>
          <Avatar name={profile?.display_name} color={profile?.avatar_color} url={profile?.avatar_url} size={34} status={profile?.status} onClick={() => setShowUserSettings(true)} />
          <div onClick={() => setShowUserSettings(true)} style={{ flex: 1, cursor: "pointer", overflow: "hidden" }}>
            <div style={{ color: C.white, fontSize: 13, fontWeight: 700, fontFamily: "'DM Sans', sans-serif", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{profile?.display_name || "User"}</div>
            <div style={{ color: C.textFaint, fontSize: 11, fontFamily: "'DM Mono', monospace" }}>@{profile?.username}</div>
          </div>
          <div style={{ display: "flex", gap: 2 }}>
            <Tip text="Mute" side="top"><IconBtn icon="🎤" /></Tip>
            <Tip text="Deafen" side="top"><IconBtn icon="🎧" /></Tip>
            <Tip text="Settings" side="top"><IconBtn icon="⚙️" onClick={() => setShowUserSettings(true)} /></Tip>
          </div>
        </div>
      </div>

      {/* ── MAIN CONTENT ── */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Topbar */}
        <div style={{ height: 48, background: C.bgSecond, borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", padding: "0 16px", gap: 12, flexShrink: 0, boxShadow: "0 1px 0 rgba(0,0,0,0.3)" }}>
          {selectedDM ? (
            <>
              <Avatar name={selectedDM.display_name} color={selectedDM.avatar_color} size={26} status={selectedDM.status} />
              <span style={{ color: C.white, fontWeight: 700, fontSize: 15, fontFamily: "'DM Sans', sans-serif" }}>{selectedDM.display_name}</span>
            </>
          ) : selectedServer === "home" ? (
            <span style={{ color: C.white, fontWeight: 700, fontSize: 15, fontFamily: "'DM Sans', sans-serif" }}>👥 Friends</span>
          ) : curChannel ? (
            <>
              <span style={{ color: C.textMuted, fontSize: 20 }}>#</span>
              <span style={{ color: C.white, fontWeight: 700, fontSize: 15, fontFamily: "'DM Sans', sans-serif" }}>{curChannel.name}</span>
              <div style={{ width: 1, height: 20, background: C.border }} />
              <span style={{ color: C.textFaint, fontSize: 13, fontFamily: "'DM Sans', sans-serif" }}>Welcome to #{curChannel.name}</span>
            </>
          ) : null}
          <div style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
            <Tip text="Search" side="top"><IconBtn icon="🔍" /></Tip>
            {selectedServer !== "home" && !selectedDM && (
              <Tip text="Members" side="top"><IconBtn icon="👥" onClick={() => setShowMemberList(s => !s)} active={showMemberList} /></Tip>
            )}
            <Tip text="Help" side="top"><IconBtn icon="❓" /></Tip>
          </div>
        </div>

        <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            {selectedServer === "home" && !selectedDM ? (
              /* Friends view */
              <div style={{ flex: 1, padding: 32, overflowY: "auto" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
                  <h2 style={{ color: C.white, fontFamily: "'DM Sans', sans-serif", fontSize: 18, fontWeight: 700 }}>Friends</h2>
                  <button onClick={() => setShowAddFriend(true)} style={{ background: C.accent, color: "#fff", border: "none", borderRadius: 6, padding: "8px 16px", fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif" }}>+ Add Friend</button>
                </div>
                {friends.length === 0 && (
                  <div style={{ textAlign: "center", paddingTop: 60 }}>
                    <div style={{ fontSize: 64, marginBottom: 16 }}>👥</div>
                    <h3 style={{ color: C.white, fontFamily: "'DM Sans', sans-serif", marginBottom: 8 }}>No friends yet</h3>
                    <p style={{ color: C.textMuted, fontFamily: "'DM Sans', sans-serif" }}>Add friends to start messaging!</p>
                  </div>
                )}
                {friends.map(f => (
                  <div key={f.id} onClick={() => handleOpenDM(f)} style={{ display: "flex", alignItems: "center", gap: 14, padding: "12px 16px", borderRadius: 10, cursor: "pointer", marginBottom: 4, transition: "background 0.1s" }}
                    onMouseEnter={e => e.currentTarget.style.background = C.bgHover}
                    onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                  >
                    <Avatar name={f.display_name} color={f.avatar_color} size={42} status={f.status} />
                    <div style={{ flex: 1 }}>
                      <div style={{ color: C.white, fontWeight: 600, fontSize: 15, fontFamily: "'DM Sans', sans-serif" }}>{f.display_name}</div>
                      <div style={{ color: C.textMuted, fontSize: 13, fontFamily: "'DM Sans', sans-serif" }}>
                        {({ online: "● Online", idle: "◐ Idle", dnd: "⊘ Do Not Disturb", offline: "○ Offline" })[f.status] || "○ Offline"}
                      </div>
                    </div>
                    <button onClick={e => { e.stopPropagation(); handleOpenDM(f); }} style={{ background: C.bgThird, border: `1px solid ${C.border}`, color: C.textMuted, borderRadius: 8, width: 36, height: 36, cursor: "pointer", fontSize: 16 }}>💬</button>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div style={{ flex: 1, overflowY: "auto", paddingTop: 16 }}>
                  {messages.length === 0 && (
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", color: C.textMuted, fontFamily: "'DM Sans', sans-serif" }}>
                      <div style={{ fontSize: 64, marginBottom: 16 }}>💬</div>
                      <h3 style={{ color: C.white, marginBottom: 8 }}>
                        {selectedDM ? `Start a conversation with ${selectedDM.display_name}` : `Welcome to #${curChannel?.name}`}
                      </h3>
                      <p>Send the first message!</p>
                    </div>
                  )}
                  {messages.map(msg => (
                    <MessageBubble key={msg.id} msg={msg} currentUid={authUser?.id} onReact={handleReact} onDelete={handleDelete} onEdit={handleEdit} />
                  ))}
                  <div ref={bottomRef} />
                </div>

                {/* Typing indicator */}
                <div style={{ minHeight: 24, padding: "0 16px 4px" }}>
                  {typingUsers.length > 0 && (
                    <div style={{ display: "flex", alignItems: "center", gap: 8, color: C.textMuted, fontSize: 13, fontFamily: "'DM Sans', sans-serif" }}>
                      <div style={{ display: "flex", gap: 3 }}>
                        {[0,1,2].map(i => <div key={i} style={{ width: 5, height: 5, borderRadius: "50%", background: C.textMuted, animation: `blink 1.4s ${i * 0.2}s infinite` }} />)}
                      </div>
                      <span><strong style={{ color: C.text }}>{typingUsers.join(", ")}</strong> {typingUsers.length > 1 ? "are" : "is"} typing...</span>
                    </div>
                  )}
                </div>

                <MessageInput
                  placeholder={selectedDM ? `Message @${selectedDM.display_name}` : `Message #${curChannel?.name || "channel"}`}
                  onSend={handleSend}
                  onTyping={handleTyping}
                />
              </>
            )}
          </div>

          {/* Member list */}
          {showMemberList && selectedServer !== "home" && !selectedDM && (
            <div style={{ width: 240, background: C.bgSecond, overflowY: "auto", padding: "12px 0", flexShrink: 0, borderLeft: `1px solid ${C.border}` }}>
              {[
                ["Online", members.filter(m => m.status !== "offline" && m.role !== "owner"), false],
                ["Admins", members.filter(m => m.role === "owner"), false],
                ["Offline", members.filter(m => m.status === "offline"), true],
              ].map(([label, group, dim]) => group.length > 0 && (
                <div key={label} style={{ marginBottom: 16 }}>
                  <div style={{ color: C.textFaint, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.8, padding: "0 10px", marginBottom: 4, fontFamily: "'DM Mono', monospace" }}>
                    {label} — {group.length}
                  </div>
                  {group.map(m => (
                    <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 10px", borderRadius: 6, cursor: "pointer", transition: "background 0.1s" }}
                      onMouseEnter={e => e.currentTarget.style.background = C.bgHover}
                      onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                    >
                      <Avatar name={m.display_name} color={m.avatar_color} url={m.avatar_url} size={32} status={m.status} />
                      <span style={{ color: dim ? C.textFaint : C.text, fontSize: 14, fontWeight: 500, fontFamily: "'DM Sans', sans-serif" }}>{m.display_name}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── CONTEXT MENUS ── */}
      {serverCtx && (
        <CtxMenu x={serverCtx.x} y={serverCtx.y} onClose={() => setServerCtx(null)} items={[
          { label: "Server Settings", icon: "⚙️", fn: () => { setSelectedServer(serverCtx.server.id); setShowServerSettings(true); } },
          { label: "Invite People", icon: "📩", fn: () => {} },
          "---",
          { label: "Leave Server", icon: "🚪", danger: true, fn: () => {} },
        ]} />
      )}
      {channelCtx && (
        <CtxMenu x={channelCtx.x} y={channelCtx.y} onClose={() => setChannelCtx(null)} items={[
          { label: "Edit Channel", icon: "✏️", fn: () => {} },
          { label: "Copy Channel ID", icon: "📋", fn: () => navigator.clipboard.writeText(channelCtx.ch.id) },
          "---",
          { label: "Delete Channel", icon: "🗑️", danger: true, fn: () => {} },
        ]} />
      )}

      {/* ── MODALS ── */}
      {showUserSettings && profile && (
        <UserSettings user={authUser} profile={profile} onClose={() => setShowUserSettings(false)} onProfileUpdate={setProfile} />
      )}
      {showServerSettings && curServer && (
        <ServerSettings server={curServer} onClose={() => setShowServerSettings(false)} onUpdate={u => setServers(s => s.map(sv => sv.id === u.id ? u : sv))} />
      )}
      {showCreateServer && (
        <Modal title="Create a Server" onClose={() => setShowCreateServer(false)}>
          <CreateServerForm onCreate={handleCreateServer} onClose={() => setShowCreateServer(false)} />
        </Modal>
      )}
      {showAddFriend && authUser && (
        <AddFriendModal currentUid={authUser.id} onClose={() => setShowAddFriend(false)} />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CREATE SERVER FORM
// ─────────────────────────────────────────────────────────────────────────────
function CreateServerForm({ onCreate, onClose }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState("#5865F2");
  const [loading, setLoading] = useState(false);
  const COLORS = ["#5865F2","#ED4245","#3BA55D","#FAA61A","#EB459E","#FF7E1C","#00B0F4","#9B59B6"];

  return (
    <div>
      <p style={{ color: C.textMuted, fontSize: 14, fontFamily: "'DM Sans', sans-serif", marginBottom: 20 }}>Give your new server a name and vibe!</p>
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 20 }}>
        <div style={{ width: 80, height: 80, borderRadius: 24, background: color, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 28, fontWeight: 700, color: "#fff", fontFamily: "'DM Sans', sans-serif" }}>
          {name ? name.slice(0, 2).toUpperCase() : "?"}
        </div>
      </div>
      <p style={{ color: C.textFaint, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, margin: "0 0 6px", fontFamily: "'DM Mono', monospace" }}>Server Name</p>
      <input value={name} onChange={e => setName(e.target.value)} placeholder="My Awesome Server" style={{ display: "block", width: "100%", background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: "11px 14px", color: C.text, fontSize: 15, fontFamily: "'DM Sans', sans-serif", outline: "none", boxSizing: "border-box", marginBottom: 16 }} />
      <p style={{ color: C.textFaint, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1, margin: "0 0 10px", fontFamily: "'DM Mono', monospace" }}>Color</p>
      <div style={{ display: "flex", gap: 8, marginBottom: 24 }}>
        {COLORS.map(c => <div key={c} onClick={() => setColor(c)} style={{ width: 32, height: 32, borderRadius: "50%", background: c, cursor: "pointer", border: color === c ? `3px solid ${C.white}` : "3px solid transparent", transition: "all 0.15s" }} />)}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
        <button onClick={onClose} style={{ background: "none", border: "none", color: C.text, fontSize: 14, cursor: "pointer", padding: "10px 16px", fontFamily: "'DM Sans', sans-serif" }}>Cancel</button>
        <button onClick={async () => { if (!name.trim()) return; setLoading(true); await onCreate(name.trim(), color); setLoading(false); onClose(); }} disabled={loading || !name.trim()} style={{ background: C.accent, color: "#fff", border: "none", borderRadius: 6, padding: "10px 24px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "'DM Sans', sans-serif", opacity: !name.trim() ? 0.5 : 1 }}>
          {loading ? "Creating..." : "Create Server"}
        </button>
      </div>
    </div>
  );
}
