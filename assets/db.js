// Accès aux données : Supabase (via l'API REST/RPC) ou mode démo localStorage.
(function () {
  const C = window.HSC_CONFIG;
  const online = Boolean(C.supabaseUrl && C.supabaseAnonKey);

  async function rpc(fn, args) {
    const key = C.supabaseAnonKey;
    const headers = { apikey: key, "Content-Type": "application/json" };
    // Les anciennes clés "anon" sont des JWT : on les envoie aussi en Bearer.
    if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
    const res = await fetch(`${C.supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers,
      body: JSON.stringify(args || {}),
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error((data && (data.message || data.hint)) || res.statusText);
    return data;
  }

  // ---------- Mode démo (localStorage) ----------
  const LS = "hsc30-demo-db";
  const load = () => JSON.parse(localStorage.getItem(LS) || "[]");
  const store = (rows) => localStorage.setItem(LS, JSON.stringify(rows));
  const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  const strip = ({ email, ...rest }) => rest;

  const demo = {
    async list() {
      return load().map(strip).sort((a, b) => a.pseudo.localeCompare(b.pseudo, "fr", { sensitivity: "base" }));
    },
    async get(pseudo, email) {
      return load().find((r) => same(r.pseudo, pseudo) && same(r.email, email)) || null;
    },
    async save(p) {
      const pseudo = String(p.pseudo || "").trim();
      const email = String(p.email || "").trim().toLowerCase();
      if (pseudo.length < 2 || pseudo.length > 64) throw new Error("Pseudo invalide (2 à 64 caractères).");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Adresse email invalide.");
      const rows = load();
      const i = rows.findIndex((r) => same(r.pseudo, pseudo));
      if (i >= 0 && !same(rows[i].email, email)) throw new Error("Ce pseudo est déjà inscrit avec un autre email.");
      const row = { ...p, pseudo, email, updated_at: new Date().toISOString() };
      if (i >= 0) rows[i] = row; else rows.push(row);
      store(rows);
      return { ok: true, created: i < 0 };
    },
    async remove(pseudo, email) {
      const rows = load();
      const kept = rows.filter((r) => !(same(r.pseudo, pseudo) && same(r.email, email)));
      store(kept);
      return kept.length !== rows.length;
    },
  };

  const remote = {
    list: () => rpc("list_participants"),
    get: (pseudo, email) => rpc("get_participant", { p_pseudo: pseudo, p_email: email }),
    save: (p) => rpc("save_participant", { p }),
    remove: (pseudo, email) => rpc("delete_participant", { p_pseudo: pseudo, p_email: email }),
  };

  window.HSC_DB = { online, ...(online ? remote : demo) };
})();

// Petits utilitaires partagés
window.esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

window.TRANSPORTS = {
  voiture: { icon: "🚗", label: "Voiture (je conduis)" },
  covoit: { icon: "🙋", label: "Covoiturage (passager)" },
  train: { icon: "🚆", label: "Train" },
  avion: { icon: "✈️", label: "Avion" },
  bus: { icon: "🚌", label: "Bus / car" },
  autre: { icon: "🧭", label: "Autre" },
};

document.addEventListener("DOMContentLoaded", () => {
  const C = window.HSC_CONFIG;
  document.querySelectorAll("[data-event-name]").forEach((n) => (n.textContent = C.event.name));
  document.querySelectorAll("[data-event-info]").forEach(
    (n) => (n.innerHTML = `${esc(C.event.dates)} · <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(C.event.venue + ", " + C.event.address)}" target="_blank" rel="noopener">${esc(C.event.venue)}, ${esc(C.event.address)}</a>`)
  );
  if (!window.HSC_DB.online) {
    const b = document.createElement("div");
    b.className = "demo-banner";
    b.innerHTML = "Mode démo : les données sont stockées uniquement dans ce navigateur. Renseigne Supabase dans <code>assets/config.js</code> pour les partager.";
    document.body.prepend(b);
  }
});
