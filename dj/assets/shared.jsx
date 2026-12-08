// Shared components for DJ Aco site

const { useState, useEffect, useRef, useMemo } = React;

// ---------- Hash router ----------
function useHashRoute() {
  const [route, setRoute] = useState(() => window.location.hash.replace("#", "") || "home");
  useEffect(() => {
    const onHash = () => setRoute(window.location.hash.replace("#", "") || "home");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return [route, (r) => { window.location.hash = r; }];
}

// ---------- Request store ----------
// Modalita' "cloud": tabella condivisa su Supabase, cosi' le richieste fatte dai
// telefoni degli ospiti arrivano al monitor del dj. Aggiornamento in realtime,
// con un refresh periodico di sicurezza se la connessione balla.
// Modalita' "local": se Supabase non e' configurato o non e' raggiungibile si
// ricade su localStorage (come prima: classifica valida solo su quel device).

const STORAGE_KEY = "dj_aco_requests_v1";
const PIN_KEY = "dj_aco_pin";

const SB = (() => {
  const cfg = window.DJ_CONFIG || {};
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return null;
  if (!window.supabase || !window.supabase.createClient) return null;
  try {
    return window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch (e) {
    return null;
  }
})();

const rowToReq = (r) => ({
  id: r.id,
  title: r.title,
  artist: r.artist,
  album: r.album,
  color: r.color,
  requester: r.requester,
  votes: r.votes,
  status: r.status,
  ts: Number(r.ts),
  voteLog: Array.isArray(r.vote_log) ? r.vote_log : [],
});

// Coda delle richieste da suonare: prima i brani con piu' voti, a parita' di
// voti chi ha chiesto prima (ts e' l'orario della prima richiesta, i voti dopo
// non lo cambiano). Suonate (played) e scartate (skipped) escono dalla coda.
const byPriority = (a, b) => (b.votes - a.votes) || (a.ts - b.ts);
const toPlayQueue = (requests) => requests.filter(r => r.status === "queued").sort(byPriority);

const CFG_OPEN = (window.DJ_CONFIG || {}).RICHIESTE_APERTE !== false;

const getPin = () => { try { return sessionStorage.getItem(PIN_KEY) || ""; } catch (e) { return ""; } };
const setPin = (pin) => { try { sessionStorage.setItem(PIN_KEY, pin); } catch (e) {} };

// Verifica il PIN del dj sul server; se il cloud non c'e', ricade sul valore locale.
async function verifyDjPin(pin) {
  if (!SB) return pin === "aco";
  try {
    const { data, error } = await SB.rpc("dj_check", { p_pin: pin });
    if (error) return pin === "aco";
    return data === true;
  } catch (e) {
    return pin === "aco";
  }
}

function useRequestStore() {
  const readLocal = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return [];
  };

  const [requests, setRequests] = useState(() => (SB ? [] : readLocal()));
  // null = in connessione, true = cloud attivo, false = solo questo dispositivo
  const [online, setOnline] = useState(SB ? null : false);
  // Richieste aperte o chiuse: le governa il dj dal monitor (tabella dj_state).
  // null = non ancora letto. Se Supabase non risponde vale RICHIESTE_APERTE di config.js.
  const [requestsOpen, setOpenState] = useState(SB ? null : CFG_OPEN);

  // ---- modalita' locale: sincronizzazione tra schede dello stesso browser ----
  useEffect(() => {
    if (SB) return;
    const onStorage = (e) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try { setRequests(JSON.parse(e.newValue)); } catch (e) {}
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const saveLocal = (next) => {
    setRequests(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch (e) {}
  };

  // ---- modalita' cloud ----
  const refresh = React.useCallback(async () => {
    if (!SB) return;
    try {
      const { data, error } = await SB
        .from("requests")
        .select("*")
        .order("ts", { ascending: false });
      if (error) { setOnline(false); setOpenState(o => o === null ? CFG_OPEN : o); return; }
      setRequests(data.map(rowToReq));
      setOnline(true);
      const st = await SB.from("dj_state").select("requests_open").eq("id", 1).maybeSingle();
      if (st.error || !st.data) setOpenState(o => o === null ? CFG_OPEN : o);
      else setOpenState(!!st.data.requests_open);
    } catch (e) {
      setOnline(false);
      setOpenState(o => o === null ? CFG_OPEN : o);
    }
  }, []);

  useEffect(() => {
    if (!SB) return;
    let alive = true;
    const tick = () => { if (alive) refresh(); };

    tick();

    // Realtime: a ogni inserimento/voto/cancellazione ricarichiamo la lista.
    // Ricaricare invece di applicare la patch tiene il codice semplice e non
    // lascia stati divergenti se un evento si perde.
    const channel = SB
      .channel("requests-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "requests" }, tick)
      .on("postgres_changes", { event: "*", schema: "public", table: "dj_state" }, tick)
      .subscribe();

    // Rete da locale: se il realtime cade, questi due lo coprono.
    const poll = setInterval(tick, 15000);
    const onVisible = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", tick);

    return () => {
      alive = false;
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", tick);
      SB.removeChannel(channel);
    };
  }, [refresh]);

  // Richiesta o voto: una sola operazione atomica lato server, cosi' due
  // telefoni che votano insieme non si annullano a vicenda.
  const request = async (track, requester) => {
    const who = (requester || "").trim() || "Anon";

    if (!SB) {
      const now = Date.now();
      const existing = requests.find(r =>
        r.title.toLowerCase() === track.title.toLowerCase() &&
        r.artist.toLowerCase() === track.artist.toLowerCase() &&
        r.status !== "played"
      );
      if (existing) {
        saveLocal(requests.map(r => r.id === existing.id
          ? { ...r, votes: r.votes + 1, voteLog: [...(r.voteLog || []), { ts: now, requester: who }] }
          : r));
      } else {
        saveLocal([
          { title: track.title, artist: track.artist, album: track.album, color: track.color,
            requester: who, id: now + "-" + Math.random().toString(36).slice(2, 6),
            votes: 1, status: "queued", ts: now, voteLog: [{ ts: now, requester: who }] },
          ...requests,
        ]);
      }
      return;
    }

    const { error } = await SB.rpc("request_track", {
      p_title: track.title,
      p_artist: track.artist,
      p_album: track.album || "",
      p_color: track.color || null,
      p_requester: who,
    });
    if (error) throw new Error(error.message);
    await refresh();
  };

  const update = async (id, patch) => {
    if (!SB) { saveLocal(requests.map(r => r.id === id ? { ...r, ...patch } : r)); return; }
    if (!("status" in patch)) return;
    const { error } = await SB.rpc("dj_set_status", { p_pin: getPin(), p_id: id, p_status: patch.status });
    if (error) throw new Error(error.message);
    await refresh();
  };

  const removeMany = async (ids) => {
    if (!ids || ids.length === 0) return;
    if (!SB) { saveLocal(requests.filter(r => !ids.includes(r.id))); return; }
    const { error } = await SB.rpc("dj_delete", { p_pin: getPin(), p_ids: ids });
    if (error) throw new Error(error.message);
    await refresh();
  };

  const remove = (id) => removeMany([id]);

  // Apre o chiude le richieste per tutti (serve il PIN, verificato sul server).
  const setRequestsOpen = async (open) => {
    if (!SB) { setOpenState(open); return; }
    const { error } = await SB.rpc("dj_set_open", { p_pin: getPin(), p_open: open });
    if (error) throw new Error(error.message);
    await refresh();
  };

  return { requests, request, update, remove, removeMany, refresh, online, cloud: !!SB, requestsOpen, setRequestsOpen };
}



// ---------- CSV catalog loader ----------
function parseCSVLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) return [];
  const headers = parseCSVLine(lines[0]).map(h => h.toLowerCase().replace(/['"]/g, ""));
  const col = (row, ...names) => {
    for (const name of names) {
      const idx = headers.indexOf(name);
      if (idx !== -1 && row[idx] != null) return row[idx].replace(/^["']|["']$/g, "").trim();
    }
    return "";
  };
  const COLORS = ["#7C4A2B","#3A6B7A","#2A5260","#4B3E6E","#D46B1F","#C1432B","#8A5A2B","#E8932A","#B8732A","#4B6E3E","#22201E"];
  return lines.slice(1).map((line, i) => {
    const row = parseCSVLine(line);
    const title = col(row, "title", "titolo", "traccia", "track", "nome");
    const artist = col(row, "artist", "artista", "artisti");
    if (!title && !artist) return null;
    return {
      title: title || "Unknown",
      artist: artist || "Unknown",
      album: col(row, "album"),
      dur: col(row, "duration", "durata", "dur", "length", "tempo"),
      color: COLORS[i % COLORS.length],
    };
  }).filter(Boolean);
}

// undefined = loading, null = error/unavailable, array = ok
function useCatalog() {
  const [catalog, setCatalog] = React.useState(undefined);
  React.useEffect(() => {
    fetch("uploads/tracce.csv")
      .then(r => { if (!r.ok) throw new Error(); return r.text(); })
      .then(text => { const parsed = parseCSV(text); setCatalog(parsed.length > 0 ? parsed : null); })
      .catch(() => setCatalog(null));
  }, []);
  return catalog;
}

// ---------- Ricerca nel catalogo completo (iTunes Search di Apple) ----------
// Gratuita, senza chiave, risponde al browser (CORS). Limite di circa 20
// ricerche al minuto per indirizzo IP: per questo si aspetta una pausa nella
// digitazione e i risultati restano in memoria. Se iTunes non risponde si
// cerca nella libreria di Aco (uploads/tracce.csv), come prima.
const ITUNES_URL = "https://itunes.apple.com/search";
const SEARCH_CACHE = new Map();
const ART_COLORS = ["#7C4A2B","#3A6B7A","#2A5260","#4B3E6E","#D46B1F","#C1432B","#8A5A2B","#E8932A","#B8732A","#4B6E3E","#22201E"];

function mmss(ms) {
  if (!ms) return "";
  const s = Math.round(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

async function searchItunes(q, signal) {
  const key = q.toLowerCase();
  if (SEARCH_CACHE.has(key)) return SEARCH_CACHE.get(key);
  const url = ITUNES_URL + "?media=music&entity=song&limit=40&country=it&term=" + encodeURIComponent(q);
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error("iTunes " + r.status);
  const data = await r.json();
  const seen = new Set();
  const out = [];
  for (const t of data.results || []) {
    if (!t.trackName || !t.artistName) continue;
    const k = songKey(t.trackName, t.artistName);
    if (seen.has(k)) continue;          // stessa canzone in album e raccolte diverse
    seen.add(k);
    out.push({
      title: t.trackName,
      artist: t.artistName,
      album: t.collectionName || "",
      dur: mmss(t.trackTimeMillis),
      art: t.artworkUrl100 || "",
      color: ART_COLORS[out.length % ART_COLORS.length],
    });
  }
  SEARCH_CACHE.set(key, out);
  return out;
}

// { results, loading, offline }: offline = iTunes non risponde, risultati dalla libreria.
function useSongSearch(query, catalog) {
  const [state, setState] = React.useState({ results: [], loading: false, offline: false });
  React.useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setState({ results: [], loading: false, offline: false }); return; }
    const ctrl = new AbortController();
    setState(s => ({ ...s, loading: true }));
    const timer = setTimeout(async () => {
      try {
        const results = await searchItunes(q, ctrl.signal);
        setState({ results, loading: false, offline: false });
      } catch (e) {
        if (ctrl.signal.aborted) return;
        const ql = q.toLowerCase();
        const results = (catalog || []).filter(t =>
          t.title.toLowerCase().includes(ql) || t.artist.toLowerCase().includes(ql) ||
          (t.album && t.album.toLowerCase().includes(ql)));
        setState({ results, loading: false, offline: true });
      }
    }, SEARCH_CACHE.has(q.toLowerCase()) ? 0 : 450);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [query, catalog]);
  return state;
}

// Chiave per riconoscere la stessa canzone scritta in modi diversi
// ("Maria (Remastered)" di "Blondie & Co." = "Maria" di "Blondie").
function normSong(s) {
  return (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/['’`]/g, "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\s(-|–)\s.*$/, " ")
    .replace(/\b(feat|ft|featuring)\b.*$/, " ")
    .replace(/[^a-z0-9]+/g, " ").trim();
}
function songKey(title, artist) {
  const first = (artist || "").split(/,|&|\bfeat\b|\bft\b|\bx\b|\band\b|\be\b|\by\b/i)[0];
  return normSong(title) + "§" + normSong(first);
}

// Chiavi delle tracce di Aco, per segnare nel monitor le richieste che ha.
function useOwnedKeys() {
  const catalog = useCatalog();
  return React.useMemo(() => new Set((catalog || []).map(t => songKey(t.title, t.artist))), [catalog]);
}

// ---------- Album art placeholder (no external images) ----------
function AlbumArt({ track, size = 52 }) {
  const initial = (track.title || "?").charAt(0).toUpperCase();
  return (
    <div
      style={{
        width: size, height: size, flexShrink: 0,
        background: track.color || "#3A6B7A",
        borderRadius: 6,
        border: "1.5px solid var(--ink)",
        display: "grid",
        placeItems: "center",
        color: "var(--cream)",
        fontFamily: "var(--font-display)",
        fontSize: size * 0.42,
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div style={{
        position: "absolute", inset: 0,
        background: "repeating-linear-gradient(135deg, transparent 0 10px, rgba(0,0,0,0.1) 10px 11px)",
        mixBlendMode: "multiply",
      }} />
      <span style={{ position: "relative" }}>{initial}</span>
      {track.art && (
        <img src={track.art} alt="" loading="lazy"
          onError={(e) => { e.currentTarget.style.display = "none"; }}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}/>
      )}
    </div>
  );
}

// ---------- Vinyl SVG decoration ----------
function Vinyl({ size = 120, spinning = false, accent = "#E8932A" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" style={{ display: "block" }}
      className={spinning ? "spin" : ""}>
      <defs>
        <radialGradient id="vg" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#2a2724" />
          <stop offset="50%" stopColor="#22201E" />
          <stop offset="100%" stopColor="#1a1917" />
        </radialGradient>
      </defs>
      <circle cx="60" cy="60" r="58" fill="url(#vg)" stroke="#22201E" strokeWidth="1.5"/>
      {[52, 46, 40, 34, 28].map((r, i) => (
        <circle key={i} cx="60" cy="60" r={r} fill="none" stroke="#1a1917" strokeWidth="0.5" opacity="0.6"/>
      ))}
      <circle cx="60" cy="60" r="16" fill={accent} stroke="#22201E" strokeWidth="1.5"/>
      <circle cx="60" cy="60" r="2.5" fill="#F1E4CE" stroke="#22201E" strokeWidth="1"/>
      <text x="60" y="58" textAnchor="middle" fontFamily="var(--font-display)" fontSize="5" fill="#22201E">Dj Aco</text>
      <text x="60" y="66" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="3" fill="#22201E">SIDE A · 33⅓</text>
    </svg>
  );
}

// ---------- QR code (real, scannable) ----------
function QRCode({ size = 160, label, value }) {
  const url = value || (window.location.origin + window.location.pathname + "#request");
  const src = "https://api.qrserver.com/v1/create-qr-code/?size=" + size + "x" + size +
    "&data=" + encodeURIComponent(url) + "&bgcolor=F7ECD8&color=22201E&qzone=1&format=svg";
  return (
    <div style={{ display: "inline-block", background: "#F7ECD8", padding: 10, border: "1.5px solid #22201E", borderRadius: 10 }}>
      <img src={src} width={size} height={size} style={{ display: "block" }} alt="QR Code"/>
      {label && (
        <div style={{ textAlign: "center", fontFamily: "var(--font-mono)", fontSize: 10, marginTop: 6, letterSpacing: "0.1em", color: "#22201E" }}>
          {label}
        </div>
      )}
    </div>
  );
}

// ---------- Top bar ----------
function TopBar({ route, navigate }) {
  return (
    <div className="topbar">
      <a className="brand" href="#home" onClick={(e) => { e.preventDefault(); navigate("home"); }}>
        <img src="assets/dj-aco-logo.png" alt="Dj Aco"/>
        <span style={{ textTransform: "none" }}>Dj Aco</span>
      </a>
      <div className="row" style={{ gap: 6 }}>
        {route === "request" && (
          <a href="#home" onClick={(e) => { e.preventDefault(); navigate("home"); }}
             style={{ fontFamily: "var(--font-mono)", fontSize: 12, textDecoration: "none", color: "var(--ink)" }}>
            ← back
          </a>
        )}
      </div>
    </div>
  );
}

// Export to window for other files
Object.assign(window, {
  useHashRoute, useRequestStore, useCatalog, useSongSearch, songKey, useOwnedKeys, AlbumArt, Vinyl, QRCode, TopBar,
  verifyDjPin, setDjPin: setPin, getDjPin: getPin, toPlayQueue,
});
