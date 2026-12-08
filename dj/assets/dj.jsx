// Link diretto al progetto Supabase, ricavato dall'URL in config.js: se il
// progetto cambia, il link segue da solo.
const dashboardUrl = (() => {
  const m = (window.DJ_CONFIG && window.DJ_CONFIG.SUPABASE_URL || "").match(/^https:\/\/([a-z0-9]+)\.supabase\.co/);
  return m ? "https://supabase.com/dashboard/project/" + m[1] : "https://supabase.com/dashboard";
})();

function MonitorPage({ store, navigate }) {
  const [now, setNow] = React.useState(Date.now());
  const [actionError, setActionError] = React.useState(null);
  // Arrivando qui da segnalibro (#monitor) il PIN non e' in sessione: le
  // richieste si vedono lo stesso, ma per agire serve sbloccare.
  const [needPin, setNeedPin] = React.useState(() => store.cloud && !getDjPin());
  // Le richieste arrivano da tutto il catalogo: segna quelle che Aco ha fra le sue tracce.
  const owned = useOwnedKeys();
  const hai = (r) => owned.has(songKey(r.title, r.artist));
  const chipHai = (size) => (
    <span title="È fra le tue tracce" style={{
      marginLeft: 10, padding: "1px 7px", borderRadius: 999, border: "1px solid var(--orange)",
      color: "var(--orange)", fontFamily: "var(--font-mono)", fontSize: size, letterSpacing: "0.08em",
      verticalAlign: "middle", whiteSpace: "nowrap",
    }}>✓ ce l'hai</span>
  );

  React.useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 10000);
    return () => clearInterval(clock);
  }, []);

  // Le azioni del dj passano dal server e possono fallire (rete, PIN scaduto).
  const run = async (fn) => {
    try { await fn(); setActionError(null); }
    catch (e) { setActionError(e.message || "operazione non riuscita"); }
  };

  // Nessun filtro per data: le richieste restano finche' il dj non preme RESET
  // dopo la serata (cosi' si possono raccogliere anche nei giorni prima).
  // In grande le prime 5 della coda, sotto in piccolo le altre.
  const queue  = toPlayQueue(store.requests);
  const top    = queue.slice(0, 5);
  const rest   = queue.slice(5);
  const played = store.requests.filter(r => r.status === "played").sort((a, b) => b.votes - a.votes);
  const skipped = store.requests.filter(r => r.status === "skipped").sort((a, b) => b.votes - a.votes);
  const setStatus = (id, status) => run(() => store.update(id, { status }));
  const hhmm = (ts) => new Date(ts).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  const allIds = store.requests.map(r => r.id);

  const [confirmReset, setConfirmReset] = React.useState(false);
  const medals = ["var(--orange)", "#aaaaaa", "#cd7f32"];

  const exportCsv = () => {
    const dateStr = new Date().toLocaleDateString("it-IT");
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const statusLabel = { queued: "in coda", played: "suonata", skipped: "scartata" };
    const rows = [["orario", "nome", "artista", "titolo", "stato"].map(q).join(",")];
    store.requests
      .flatMap(r => (r.voteLog || [{ ts: r.ts, requester: r.requester }]).map(v => ({ ...v, title: r.title, artist: r.artist, status: r.status })))
      .sort((a, b) => a.ts - b.ts)
      .forEach(v => {
        const t = new Date(v.ts).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        rows.push([t, v.requester, v.artist, v.title, statusLabel[v.status] || v.status].map(q).join(","));
      });
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `classifica-${dateStr.replace(/\//g, "-")}.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div style={{
      background: "var(--ink)", color: "var(--cream)",
      minHeight: "100vh", padding: "40px 32px", boxSizing: "border-box",
    }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 40 }}>
        <div>
          <button
            onClick={() => navigate("home")}
            style={{
              background: "transparent", border: "none", cursor: "pointer",
              fontFamily: "var(--font-mono)", fontSize: 11, color: "rgba(255,255,255,0.35)",
              letterSpacing: "0.1em", padding: 0, marginBottom: 10,
            }}
            onMouseEnter={e => e.currentTarget.style.color = "var(--cream)"}
            onMouseLeave={e => e.currentTarget.style.color = "rgba(255,255,255,0.35)"}
          >← home</button>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 10, letterSpacing: "0.2em", color: "var(--orange)", marginBottom: 6 }}>
            ● RICHIESTE IN CODA · {queue.length}
          </div>
          <div style={{ fontFamily: "var(--font-display)", fontSize: 52, lineHeight: 0.9 }}>
            Da suonare<span style={{ color: "var(--orange)" }}>.</span>
          </div>
          <div style={{ marginTop: 16 }}>
            <RequestsToggle store={store} run={run}/>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10 }}>
          <div style={{ textAlign: "right", fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--cream-2)", lineHeight: 1.8 }}>
            <div>{new Date(now).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}</div>
            <ConnectionStatus store={store}/>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              onClick={exportCsv}
              style={{
                background: "transparent", border: "1px solid rgba(255,255,255,0.15)",
                color: "rgba(255,255,255,0.3)", borderRadius: 6, padding: "3px 8px",
                fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: "0.1em", cursor: "pointer",
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = "var(--orange)"; e.currentTarget.style.color = "var(--orange)"; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.15)"; e.currentTarget.style.color = "rgba(255,255,255,0.3)"; }}
            >ESPORTA</button>
            <button
              onClick={() => setConfirmReset(true)}
              style={{
                background: "transparent", border: "1px solid rgba(255,255,255,0.15)",
                color: "rgba(255,255,255,0.3)", borderRadius: 6, padding: "3px 8px",
                fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: "0.1em", cursor: "pointer",
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = "var(--orange)"; e.currentTarget.style.color = "var(--orange)"; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.15)"; e.currentTarget.style.color = "rgba(255,255,255,0.3)"; }}
            >RESET</button>
          </div>
        </div>
      </div>

      {store.cloud && store.online === false && (
        <div role="alert" style={{
          marginBottom: 24, padding: "14px 16px", borderRadius: 8,
          border: "1px solid var(--orange)", background: "rgba(232,147,42,0.08)",
        }}>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--orange)", marginBottom: 6, letterSpacing: "0.05em" }}>
            ⚠ Le richieste dai telefoni non stanno arrivando
          </div>
          <div style={{ fontSize: 13, color: "var(--cream-2)", lineHeight: 1.5 }}>
            Di solito il progetto Supabase è andato in pausa per inattività.{" "}
            <a href={dashboardUrl} target="_blank" rel="noopener noreferrer"
               style={{ color: "var(--orange)", textDecoration: "underline" }}>
              Aprilo dalla dashboard
            </a>{" "}
            e premi «Resume project»: torna online in pochi minuti e questo avviso sparisce da solo.
          </div>
        </div>
      )}

      {needPin && <PinUnlock onDone={() => setNeedPin(false)}/>}

      {actionError && (
        <div role="alert" style={{
          marginBottom: 24, padding: "10px 14px", borderRadius: 8,
          border: "1px solid var(--orange)", color: "var(--orange)",
          fontFamily: "var(--font-mono)", fontSize: 12,
        }}>
          {actionError}
        </div>
      )}

      {/* Prime 5 della coda */}
      {top.length === 0 ? (
        <div style={{ marginTop: 80, textAlign: "center", fontFamily: "var(--font-mono)", fontSize: 14, color: "var(--cream-2)", letterSpacing: "0.1em" }}>
          Nessuna richiesta ancora.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          {top.map((r, i) => (
            <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 24 }}>
              <div style={{
                width: 72, flexShrink: 0, textAlign: "right",
                fontFamily: "var(--font-display)", fontSize: 60, lineHeight: 1,
                color: i < 3 ? medals[i] : "rgba(255,255,255,0.25)",
              }}>
                {i + 1}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  fontFamily: "var(--font-display)", fontSize: 34, lineHeight: 1.1,
                  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                }}>
                  {r.title}
                </div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 15, color: "var(--cream-2)", marginTop: 4, letterSpacing: "0.05em" }}>
                  {r.artist}
                  <span style={{ color: "rgba(255,255,255,0.3)" }}> · {hhmm(r.ts)}</span>
                  {hai(r) && chipHai(11)}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 16, flexShrink: 0 }}>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 40, color: "var(--orange)" }}>
                  {r.votes}
                </div>
                <ActionBtn size={40} title="Scarta" hover="#FF7A63" onClick={() => setStatus(r.id, "skipped")}>✕</ActionBtn>
                <ActionBtn size={40} title="Segna come suonata" onClick={() => setStatus(r.id, "played")}>✓</ActionBtn>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Resto della coda, compatto: per farsi un'idea di cosa c'e' dopo */}
      {rest.length > 0 && (
        <div style={{ marginTop: 40, borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: 20 }}>
          <div style={{ fontFamily: "var(--font-mono)", fontSize: 10, letterSpacing: "0.2em", color: "rgba(255,255,255,0.45)", marginBottom: 12 }}>
            ALTRE IN CODA · {rest.length}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {rest.map((r, i) => (
              <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <div style={{ width: 28, flexShrink: 0, textAlign: "right", fontFamily: "var(--font-mono)", fontSize: 12, color: "rgba(255,255,255,0.3)" }}>
                  {i + 6}
                </div>
                <div style={{ flex: 1, minWidth: 0, fontSize: 16, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {r.title}
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--cream-2)" }}> · {r.artist}</span>
                </div>
                {hai(r) && <div style={{ flexShrink: 0, marginLeft: -10 }}>{chipHai(9)}</div>}
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "rgba(255,255,255,0.3)", flexShrink: 0 }}>
                  {hhmm(r.ts)}
                </div>
                <div style={{ width: 32, textAlign: "right", fontFamily: "var(--font-mono)", fontSize: 14, color: "var(--orange)", flexShrink: 0 }}>
                  {r.votes}v
                </div>
                <ActionBtn size={26} title="Scarta" hover="#FF7A63" onClick={() => setStatus(r.id, "skipped")}>✕</ActionBtn>
                <ActionBtn size={26} title="Segna come suonata" onClick={() => setStatus(r.id, "played")}>✓</ActionBtn>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Dialog conferma reset */}
      {confirmReset && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)",
          display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100,
        }}>
          <div style={{
            background: "#2a2724", border: "1.5px solid rgba(255,255,255,0.15)",
            borderRadius: 14, padding: "28px 32px", textAlign: "center", minWidth: 260,
          }}>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: 13, color: "var(--cream)", marginBottom: 20, letterSpacing: "0.05em" }}>
              Il reset cancella tutte le richieste.<br/>Vuoi prima esportarle?
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
              <button
                onClick={() => { exportCsv(); run(() => store.removeMany(allIds)); setConfirmReset(false); }}
                style={{
                  background: "var(--orange)", border: "none", borderRadius: 8,
                  padding: "8px 22px", fontFamily: "var(--font-mono)", fontSize: 11,
                  letterSpacing: "0.1em", color: "var(--ink)", cursor: "pointer",
                }}>SÌ</button>
              <button
                onClick={() => { run(() => store.removeMany(allIds)); setConfirmReset(false); }}
                style={{
                  background: "transparent", border: "1px solid rgba(255,255,255,0.25)", borderRadius: 8,
                  padding: "8px 22px", fontFamily: "var(--font-mono)", fontSize: 11,
                  letterSpacing: "0.1em", color: "var(--cream-2)", cursor: "pointer",
                }}>NO</button>
            </div>
          </div>
        </div>
      )}

      {/* Storico */}
      {played.length > 0 && (
        <div style={{ marginTop: 48, borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: 24 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: 10, letterSpacing: "0.2em", color: "rgba(255,255,255,0.3)" }}>
              SUONATE
            </div>
            <button
              onClick={() => run(() => store.removeMany(played.map(r => r.id)))}
              style={{
                background: "transparent", border: "1px solid rgba(255,255,255,0.15)",
                color: "rgba(255,255,255,0.3)", borderRadius: 6, padding: "3px 8px",
                fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: "0.1em", cursor: "pointer",
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.4)"; e.currentTarget.style.color = "rgba(255,255,255,0.6)"; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.15)"; e.currentTarget.style.color = "rgba(255,255,255,0.3)"; }}
            >CANCELLA</button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {played.map(r => (
              <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 16, opacity: 0.4 }}>
                <div style={{ flex: 1, minWidth: 0, textDecoration: "line-through", fontSize: 16, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {r.title}
                </div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--cream-2)", flexShrink: 0 }}>
                  {r.artist}
                </div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 12, flexShrink: 0 }}>
                  {r.votes}v
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Scartate: con ↺ tornano in coda, se la ✕ e' partita per sbaglio */}
      {skipped.length > 0 && (
        <div style={{ marginTop: 32, borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: 24 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <div style={{ fontFamily: "var(--font-mono)", fontSize: 10, letterSpacing: "0.2em", color: "rgba(255,255,255,0.3)" }}>
              SCARTATE
            </div>
            <button
              onClick={() => run(() => store.removeMany(skipped.map(r => r.id)))}
              style={{
                background: "transparent", border: "1px solid rgba(255,255,255,0.15)",
                color: "rgba(255,255,255,0.3)", borderRadius: 6, padding: "3px 8px",
                fontFamily: "var(--font-mono)", fontSize: 9, letterSpacing: "0.1em", cursor: "pointer",
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.4)"; e.currentTarget.style.color = "rgba(255,255,255,0.6)"; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.15)"; e.currentTarget.style.color = "rgba(255,255,255,0.3)"; }}
            >CANCELLA</button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {skipped.map(r => (
              <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 16 }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: 16, opacity: 0.4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {r.title}
                </div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--cream-2)", opacity: 0.4, flexShrink: 0 }}>
                  {r.artist}
                </div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 12, opacity: 0.4, flexShrink: 0 }}>
                  {r.votes}v
                </div>
                <ActionBtn size={22} title="Rimetti in coda" onClick={() => setStatus(r.id, "queued")}>↺</ActionBtn>
              </div>
            ))}
          </div>
        </div>
      )}

      <PreflightMemo/>
    </div>
  );
}

// Pulsante tondo delle azioni del dj: ✓ suonata, ✕ scartata, ↺ rimetti in coda.
// Apre o chiude le richieste per tutti i telefoni (serve il PIN del dj).
function RequestsToggle({ store, run }) {
  const [busy, setBusy] = React.useState(false);
  const open = store.requestsOpen;
  if (!store.cloud || open === null) return null;
  const toggle = async () => {
    if (busy) return;
    if (open && !window.confirm("Chiudere le richieste? Gli ospiti vedranno «disponibili durante l'evento».")) return;
    setBusy(true);
    await run(() => store.setRequestsOpen(!open));
    setBusy(false);
  };
  const color = open ? "var(--orange)" : "rgba(255,255,255,0.55)";
  return (
    <button
      onClick={toggle}
      disabled={busy}
      title={open ? "Tocca per chiudere le richieste" : "Tocca per aprire le richieste"}
      style={{
        background: open ? "rgba(232,147,42,0.12)" : "transparent",
        border: "1px solid " + color, color, borderRadius: 999, padding: "6px 14px",
        fontFamily: "var(--font-mono)", fontSize: 11, letterSpacing: "0.12em",
        cursor: busy ? "wait" : "pointer", opacity: busy ? 0.6 : 1, whiteSpace: "nowrap",
      }}
    >
      {open ? "● RICHIESTE APERTE" : "○ RICHIESTE CHIUSE"}
      <span style={{ opacity: 0.6 }}> · {busy ? "…" : open ? "chiudi" : "apri"}</span>
    </button>
  );
}

function ActionBtn({ size, title, hover = "var(--orange)", onClick, children }) {
  const big = size >= 40;
  const idleBorder = big ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.2)";
  const idleColor = big ? "rgba(255,255,255,0.4)" : "rgba(255,255,255,0.35)";
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      style={{
        width: size, height: size, borderRadius: "50%", flexShrink: 0,
        background: "transparent", border: `${big ? 1.5 : 1}px solid ${idleBorder}`,
        color: idleColor, fontSize: Math.round(size * 0.45), cursor: "pointer",
        display: "grid", placeItems: "center", transition: "all 0.15s",
      }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = hover; e.currentTarget.style.color = hover; }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = idleBorder; e.currentTarget.style.color = idleColor; }}
    >{children}</button>
  );
}

// Promemoria operativo: vive solo qui, dietro PIN, perche' /dj e' pubblico e
// gli ospiti non devono leggere note di servizio.
function PreflightMemo() {
  const [open, setOpen] = React.useState(true);

  const item = (n, children) => (
    <li style={{ display: "flex", gap: 12, marginBottom: 10, lineHeight: 1.5 }}>
      <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--orange)", flexShrink: 0 }}>{n}</span>
      <span style={{ fontSize: 13, color: "var(--cream-2)" }}>{children}</span>
    </li>
  );

  return (
    <div style={{ marginTop: 56, borderTop: "1px solid rgba(255,255,255,0.1)", paddingTop: 20 }}>
      <button
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        style={{
          background: "transparent", border: "none", padding: 0, cursor: "pointer",
          fontFamily: "var(--font-mono)", fontSize: 10, letterSpacing: "0.2em",
          color: "rgba(255,255,255,0.3)",
        }}
        onMouseEnter={e => e.currentTarget.style.color = "rgba(255,255,255,0.6)"}
        onMouseLeave={e => e.currentTarget.style.color = "rgba(255,255,255,0.3)"}
      >
        {open ? "−" : "+"} PRIMA DELLA SERATA
      </button>

      {open && (
        <ol style={{ listStyle: "none", padding: 0, margin: "16px 0 0", maxWidth: 620 }}>
          {item("01", <>
            <strong style={{ color: "var(--cream)", fontWeight: 600 }}>Controlla che il database sia sveglio qualche ora prima.</strong>{" "}
            Supabase mette in pausa i progetti gratuiti dopo circa una settimana senza traffico: la rasp lo tiene sveglio ogni 3 giorni, ma se la pastiglia è rossa{" "}
            <a href={dashboardUrl} target="_blank" rel="noopener noreferrer"
               style={{ color: "var(--orange)", textDecoration: "underline" }}>
              apri la dashboard
            </a>{" "}
            e premi «Resume project».
          </>)}
          {item("02", <>
            <strong style={{ color: "var(--cream)", fontWeight: 600 }}>Guarda la pastiglia in alto a destra, accanto all'orario.</strong>{" "}
            Se è arancione e dice <span className="status-pill" style={{ color: "var(--orange)", fontSize: 10, padding: "2px 8px", verticalAlign: "middle" }}>
              <span className="dot live"/>LIVE
            </span>{" "}
            le richieste dai telefoni stanno arrivando. Se è rossa (OFFLINE o SOLO QUESTO PC), no.
          </>)}
          {item("03", <>
            <strong style={{ color: "var(--cream)", fontWeight: 600 }}>Dopo la serata premi RESET.</strong>{" "}
            Le richieste non scadono da sole: restano in coda finché non le azzeri, e il reset propone prima di esportarle.
          </>)}
        </ol>
      )}
    </div>
  );
}

// Sblocco delle azioni riservate quando si arriva al monitor senza passare
// dalla password della home. La lettura delle richieste resta libera.
function PinUnlock({ onDone }) {
  const [pin, setPin] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [wrong, setWrong] = React.useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const ok = await verifyDjPin(pin);
    setBusy(false);
    if (ok) { setDjPin(pin); onDone(); }
    else { setWrong(true); setPin(""); }
  };

  return (
    <form onSubmit={submit} style={{
      marginBottom: 24, padding: "12px 14px", borderRadius: 8,
      border: "1px dashed rgba(255,255,255,0.25)",
      display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
    }}>
      <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--cream-2)" }}>
        {wrong ? "PIN errato, riprova" : "PIN dj per gestire le richieste"}
      </span>
      <input
        type="password"
        value={pin}
        onChange={e => { setPin(e.target.value); setWrong(false); }}
        placeholder="PIN"
        style={{
          background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.2)",
          color: "var(--cream)", borderRadius: 6, padding: "6px 10px",
          fontFamily: "var(--font-mono)", fontSize: 12, width: 120,
        }}
      />
      <button type="submit" disabled={busy} style={{
        background: "var(--orange)", border: "none", borderRadius: 6,
        padding: "6px 14px", cursor: "pointer", fontFamily: "var(--font-mono)",
        fontSize: 11, color: "var(--ink)", letterSpacing: "0.1em", opacity: busy ? 0.6 : 1,
      }}>{busy ? "…" : "SBLOCCA"}</button>
    </form>
  );
}

// Stato della connessione: il dj deve capire a colpo d'occhio se sta vedendo
// le richieste di tutti o solo quelle fatte da questo dispositivo.
function ConnectionStatus({ store }) {
  let color = "rgba(255,255,255,0.45)";
  let text = "connessione…";
  let live = false;

  if (!store.cloud) {
    color = "#FF7A63";
    text = "SOLO QUESTO PC";
  } else if (store.online === true) {
    color = "var(--orange)";
    text = "LIVE";
    live = true;
  } else if (store.online === false) {
    color = "#FF7A63";
    text = "OFFLINE";
  }

  return (
    <div className="status-pill" style={{ color }} title={
      live ? "Le richieste dai telefoni stanno arrivando"
           : "Le richieste dai telefoni NON stanno arrivando"
    }>
      <span className={"dot" + (live ? " live" : "")}/>
      {text}
    </div>
  );
}

window.MonitorPage = MonitorPage;
