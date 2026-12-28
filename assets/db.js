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
    if (!res.ok) {
      const msg = (data && (data.message || data.hint)) || res.statusText;
      // Code changé entre-temps : on l'oublie et on redemande
      if (fn !== "check_access" && /Code d.accès incorrect/.test(msg)) {
        localStorage.removeItem(CODE_KEY);
        location.reload();
      }
      throw new Error(msg);
    }
    return data;
  }

  // ---------- Code d'accès partagé ----------
  // Vérifié par la base à chaque requête ; on le garde dans le navigateur
  // pour ne pas le redemander à chaque visite.
  const CODE_KEY = "hsc30-code";
  let code = localStorage.getItem(CODE_KEY) || "";

  function unlock() {
    document.body.classList.remove("locked");
    const g = document.getElementById("gate");
    if (g) g.remove();
  }

  function requireAccess() {
    if (!online) return Promise.resolve();
    document.body.classList.add("locked");
    return new Promise(async (resolve) => {
      if (code) {
        try {
          if (await rpc("check_access", { p_code: code })) { unlock(); return resolve(); }
        } catch (e) { /* on affiche le formulaire de code */ }
      }
      const gate = document.createElement("div");
      gate.id = "gate";
      gate.className = "wrap";
      gate.innerHTML = `
        <form class="card gate">
          <h2>🔒 Code d'accès</h2>
          <p class="muted">Ce site est réservé à la communauté. Le code est donné sur le Discord.</p>
          <div class="row">
            <input type="password" id="gate-code" placeholder="Code d'accès" autocomplete="off" required />
            <button class="btn" type="submit">Entrer</button>
          </div>
          <p class="msg err" id="gate-msg"></p>
        </form>`;
      document.querySelector(".site-header").after(gate);
      const input = gate.querySelector("#gate-code");
      input.focus();
      gate.querySelector("form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const msg = gate.querySelector("#gate-msg");
        msg.textContent = "";
        try {
          if (await rpc("check_access", { p_code: input.value })) {
            code = input.value;
            localStorage.setItem(CODE_KEY, code);
            unlock();
            resolve();
          } else {
            msg.textContent = "Code incorrect.";
            input.select();
          }
        } catch (err) {
          msg.textContent = "Erreur : " + err.message;
        }
      });
    });
  }

  // ---------- Mode démo (localStorage) ----------
  const LS = "hsc30-demo-db";
  const load = () => JSON.parse(localStorage.getItem(LS) || "[]");
  const store = (rows) => localStorage.setItem(LS, JSON.stringify(rows));
  const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  const strip = ({ password, ...rest }) => rest;

  // Mode démo uniquement : mot de passe comparé en clair dans le navigateur.
  const demo = {
    async list() {
      return load().map(strip).sort((a, b) => a.pseudo.localeCompare(b.pseudo, "fr", { sensitivity: "base" }));
    },
    async get(pseudo, password) {
      const r = load().find((r) => same(r.pseudo, pseudo) && r.password === password);
      return r ? strip(r) : null;
    },
    async save(p) {
      const pseudo = String(p.pseudo || "").trim();
      const password = String(p.password || "");
      if (pseudo.length < 2 || pseudo.length > 64) throw new Error("Pseudo invalide (2 à 64 caractères).");
      if (password.length < 4 || password.length > 72) throw new Error("Mot de passe invalide (4 à 72 caractères).");
      const rows = load();
      const i = rows.findIndex((r) => same(r.pseudo, pseudo));
      if (i >= 0 && rows[i].password !== password) throw new Error("Ce pseudo est déjà inscrit : mot de passe incorrect.");
      const row = { ...p, pseudo, password, updated_at: new Date().toISOString() };
      if (i >= 0) rows[i] = row; else rows.push(row);
      store(rows);
      return { ok: true, created: i < 0 };
    },
    async remove(pseudo, password) {
      const rows = load();
      const kept = rows.filter((r) => !(same(r.pseudo, pseudo) && r.password === password));
      store(kept);
      return kept.length !== rows.length;
    },
  };

  const remote = {
    list: () => rpc("list_participants", { p_code: code }),
    get: (pseudo, password) => rpc("get_participant", { p_code: code, p_pseudo: pseudo, p_password: password }),
    save: (p) => rpc("save_participant", { p_code: code, p }),
    remove: (pseudo, password) => rpc("delete_participant", { p_code: code, p_pseudo: pseudo, p_password: password }),
  };

  window.HSC_DB = { online, requireAccess, ...(online ? remote : demo) };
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

window.CERTAINTY = {
  sur: { icon: "✅", label: "C'est sûr", hint: "réservé / confirmé" },
  probable: { icon: "🟡", label: "Probable", hint: "c'est ce que j'imagine, ça devrait être ça" },
  incertain: { icon: "❓", label: "Pas sûr", hint: "je pense, mais rien n'est décidé" },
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
