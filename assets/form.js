(function () {
  const C = window.HSC_CONFIG;
  const DB = window.HSC_DB;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const form = $("#form");
  const KEY = "hsc30-me";

  // ---------- Construction des cases à cocher ----------
  function renderChecks(target, items, name) {
    $(target).innerHTML = items
      .map(
        (it) => `<label class="check">
          <input type="checkbox" name="${name}" value="${esc(it.id)}" />
          <span><b>${esc(it.label)}</b>${it.hint ? `<small>${esc(it.hint)}</small>` : ""}</span>
        </label>`
      )
      .join("");
  }
  renderChecks("#days", C.days, "days");
  renderChecks("#nights", C.nights, "nights");

  // ---------- Bloc trajet (aller / retour) ----------
  // Libellés selon le moyen de transport
  const LABELS = {
    voiture: { from: "Ville de départ", to: "Ville d'arrivée", via: "Itinéraire / villes de passage", viaPh: "ex. Paris → Lille → Bruxelles → Neuss" },
    covoit: { from: "Lieu de prise en charge", to: "Lieu de dépose", via: "Étapes", viaPh: "" },
    train: { from: "Gare de départ", to: "Gare d'arrivée", via: "Correspondances", viaPh: "ex. Paris Nord → Köln Hbf (Eurostar), puis RE vers Neuss", number: "N° de train" },
    avion: { from: "Aéroport de départ", to: "Aéroport d'arrivée", via: "Escales", viaPh: "ex. aucune / via Francfort", number: "N° de vol" },
    bus: { from: "Gare routière de départ", to: "Arrêt d'arrivée", via: "Correspondances", viaPh: "", number: "Compagnie / n° de ligne" },
    autre: { from: "Départ", to: "Arrivée", via: "Étapes", viaPh: "", number: "Référence" },
  };
  const PH = {
    outbound: { to: { voiture: "Neuss", train: "ex. Neuss Hbf / Düsseldorf Hbf", avion: "ex. DUS – Düsseldorf", bus: "ex. Düsseldorf ZOB" } },
    return_trip: { from: { voiture: "Neuss", train: "ex. Neuss Hbf / Düsseldorf Hbf", avion: "ex. DUS – Düsseldorf", bus: "ex. Düsseldorf ZOB" } },
  };

  function renderTrip(key) {
    const opts = Object.entries(TRANSPORTS)
      .map(([v, t]) => `<option value="${v}">${t.icon} ${esc(t.label)}</option>`)
      .join("");
    const n = (f) => `${key}.${f}`;
    $("#" + key).innerHTML = `
      <div class="certainty" data-name="${n("certainty")}"></div>
      <div class="grid">
        <label>Moyen de transport
          <select name="${n("transport")}"><option value="">— choisir —</option>${opts}</select>
        </label>
        <label>Date <input type="date" name="${n("date")}" min="${C.tripDates.min}" max="${C.tripDates.max}" /></label>
      </div>
      <div class="grid trip-fields" hidden>
        <label><span data-lbl="from">Départ</span> <input name="${n("from")}" /></label>
        <label><span data-lbl="to">Arrivée</span> <input name="${n("to")}" /></label>
        <label>Heure de départ <input type="time" name="${n("dep_time")}" /></label>
        <label>Heure d'arrivée (estimée) <input type="time" name="${n("arr_time")}" /></label>
        <label data-show="train avion bus autre"><span data-lbl="number">N°</span> <input name="${n("number")}" /></label>
        <label data-show="voiture">Places libres pour du covoiturage
          <input type="number" min="0" max="8" name="${n("seats")}" placeholder="0" />
        </label>
        <label data-show="covoit">Avec qui ? (conducteur)
          <input name="${n("driver")}" list="drivers-list" placeholder="Pseudo du conducteur, ou « je cherche »" />
        </label>
        <label class="wide" data-show="voiture covoit train avion bus autre"><span data-lbl="via">Étapes</span>
          <input name="${n("via")}" />
        </label>
        <label class="wide" data-show="avion">Transfert aéroport ⇄ Neuss
          <input name="${n("transfer")}" placeholder="ex. S-Bahn S11 DUS → Neuss, taxi, location de voiture…" />
        </label>
        <label class="wide">Remarques sur le trajet
          <input name="${n("notes")}" placeholder="ex. je peux faire un détour par Liège" />
        </label>
      </div>`;
    const sel = $(`[name="${n("transport")}"]`);
    sel.addEventListener("change", () => {
      updateTrip(key);
      // En train : Neuss pré-rempli (arrivée à l'aller, départ au retour) si le champ est vide
      if (sel.value === "train") {
        const f = $(`[name="${n(key === "outbound" ? "to" : "from")}"]`);
        if (!f.value.trim()) f.value = "Neuss";
      }
    });
  }

  function updateTrip(key) {
    const box = $("#" + key);
    const t = $(`[name="${key}.transport"]`).value;
    const fields = $(".trip-fields", box);
    fields.hidden = !t;
    if (!t) return;
    const L = LABELS[t];
    $$("[data-lbl]", box).forEach((s) => (s.textContent = L[s.dataset.lbl] || s.textContent));
    $$("[data-show]", box).forEach((el) => (el.hidden = !el.dataset.show.split(" ").includes(t)));
    $(`[name="${key}.via"]`).placeholder = L.viaPh || "";
    for (const f of ["from", "to"]) {
      const ph = PH[key]?.[f]?.[t];
      $(`[name="${key}.${f}"]`).placeholder = ph || "";
    }
  }

  renderTrip("outbound");
  renderTrip("return_trip");

  // ---------- Hôtels proposés par TaKeTV ----------
  const hotelInput = form.hotel_name;
  $("#hotel-picks").innerHTML = (C.hotels || [])
    .map(
      (h) => `<div class="hotel-pick">
        <button type="button" class="oc-pick" data-hotel="${esc(h)}">🏨 ${esc(h)}</button>
        <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(h)}" target="_blank" rel="noopener" title="Voir ${esc(h)} sur la carte">carte ↗</a>
      </div>`
    )
    .join("");
  const syncPicks = () =>
    $$("#hotel-picks [data-hotel]").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.hotel.toLowerCase() === hotelInput.value.trim().toLowerCase()))
    );
  $$("#hotel-picks [data-hotel]").forEach((b) =>
    b.addEventListener("click", () => {
      hotelInput.value = b.dataset.hotel;
      syncPicks();
    })
  );
  hotelInput.addEventListener("input", syncPicks);

  // ---------- Niveaux de certitude ----------
  const NO_CERT = "Indique à quel point c'est sûr (facultatif).";
  $$(".certainty").forEach((box) => {
    box.innerHTML =
      `<span class="certainty-label">Niveau de certitude</span>
       <div class="seg">` +
      Object.entries(CERTAINTY)
        .map(
          ([v, c]) => `<label class="cert-opt cert-${v}" title="${esc(c.hint)}">
            <input type="radio" name="${esc(box.dataset.name)}" value="${v}" />
            <span>${c.icon} ${esc(c.label)}</span>
          </label>`
        )
        .join("") +
      `</div><small class="certainty-hint">${NO_CERT}</small>`;
    box.addEventListener("change", () => updateCertHint(box));
  });
  // Affiche l'explication du niveau choisi sous les boutons
  function updateCertHint(box) {
    const v = $("input:checked", box)?.value;
    $(".certainty-hint", box).textContent = v ? `${CERTAINTY[v].icon} ${CERTAINTY[v].hint}` : NO_CERT;
  }
  // Par défaut, le retour reprend le moyen de l'aller
  $('[name="outbound.transport"]').addEventListener("change", (e) => {
    const r = $('[name="return_trip.transport"]');
    if (!r.value) { r.value = e.target.value; r.dispatchEvent(new Event("change")); }
  });

  // ---------- Lecture / écriture du formulaire ----------
  function readForm() {
    const data = { days: [], nights: [], outbound: {}, return_trip: {} };
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.name === "days" || el.name === "nights") { if (el.checked) data[el.name].push(el.value); continue; }
      if (el.type === "checkbox") { data[el.name] = el.checked; continue; }
      const [a, b] = el.name.split(".");
      if (el.type === "radio") {
        if (el.checked) { if (b) data[a][b] = el.value; else data[a] = el.value; }
        continue;
      }
      if (b) {
        // on n'enregistre que les champs visibles pour le transport choisi
        const hidden = el.closest("[hidden]");
        if (!hidden && el.value.trim() !== "") data[a][b] = el.type === "number" ? Number(el.value) : el.value.trim();
      } else data[a] = el.type === "password" ? el.value : el.value.trim();
    }
    return data;
  }

  function fillForm(p) {
    form.reset();
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.name === "days" || el.name === "nights") { el.checked = (p[el.name] || []).includes(el.value); continue; }
      if (el.type === "checkbox") { el.checked = !!p[el.name]; continue; }
      const [a, b] = el.name.split(".");
      const v = b ? (p[a] || {})[b] : p[a];
      if (el.type === "radio") { el.checked = el.value === v; continue; }
      el.value = v ?? "";
    }
    updateTrip("outbound");
    updateTrip("return_trip");
    syncPicks();
    $$(".certainty").forEach(updateCertHint);
  }

  // ---------- Messages ----------
  function say(id, text, type = "ok") {
    const m = $(id);
    m.textContent = text;
    m.className = "msg " + type;
  }

  // ---------- Suggestions (hôtels, conducteurs) ----------
  async function loadSuggestions() {
    try {
      const rows = await DB.list();
      const hotels = [...new Set([...(C.hotels || []), ...rows.map((r) => r.hotel_name).filter(Boolean)])].sort();
      $("#hotels-list").innerHTML = hotels.map((h) => `<option value="${esc(h)}">`).join("");
      const drivers = rows.filter((r) => r.outbound?.transport === "voiture" || r.return_trip?.transport === "voiture");
      $("#drivers-list").innerHTML = drivers.map((r) => `<option value="${esc(r.pseudo)}">`).join("");
    } catch (e) {
      console.warn(e);
    }
  }

  // ---------- Retrouver son inscription ----------
  async function lookup(pseudo, password) {
    if (!pseudo || !password) return say("#lk-msg", "Indique ton pseudo et ton mot de passe.", "err");
    try {
      const p = await DB.get(pseudo, password);
      if (!p) return say("#lk-msg", "Pseudo ou mot de passe incorrect.", "err");
      fillForm(p);
      form.password.value = password;
      $("#del-btn").hidden = false;
      say("#lk-msg", `Inscription de ${p.pseudo} chargée — tu peux la modifier ci-dessous.`);
    } catch (e) {
      say("#lk-msg", "Erreur : " + e.message, "err");
    }
  }

  $("#lk-btn").addEventListener("click", () => lookup($("#lk-pseudo").value.trim(), $("#lk-password").value));
  $("#lk-password").addEventListener("keydown", (e) => e.key === "Enter" && $("#lk-btn").click());

  // ---------- Enregistrer ----------
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = readForm();
    if (!data.pseudo || data.pseudo.length < 2) return say("#msg", "Le pseudo est obligatoire.", "err");
    if (!data.password || data.password.length < 4) return say("#msg", "Le mot de passe doit faire au moins 4 caractères.", "err");
    if (!data.days.length) return say("#msg", "Coche au moins un jour de présence.", "err");
    const fmt = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
    for (const [key, label] of [["outbound", "aller"], ["return_trip", "retour"]]) {
      const d = data[key].date;
      if (d && (d < C.tripDates.min || d > C.tripDates.max))
        return say("#msg", `La date du trajet ${label} doit être entre le ${fmt(C.tripDates.min)} et le ${fmt(C.tripDates.max)}.`, "err");
    }
    if (data.outbound.date && data.return_trip.date && data.return_trip.date < data.outbound.date)
      return say("#msg", "La date du retour est avant celle de l'aller.", "err");
    const btn = $("#save-btn");
    btn.disabled = true;
    try {
      const r = await DB.save(data);
      localStorage.setItem(KEY, JSON.stringify({ pseudo: data.pseudo }));
      $("#del-btn").hidden = false;
      say("#msg", r && r.created === false ? "✅ Inscription mise à jour !" : "✅ Inscription enregistrée, à bientôt à Neuss !");
      $("#msg").insertAdjacentHTML("beforeend", ' <a href="recap.html">Voir le récapitulatif →</a>');
      loadSuggestions();
    } catch (err) {
      say("#msg", "Erreur : " + err.message, "err");
    } finally {
      btn.disabled = false;
    }
  });

  // ---------- Supprimer ----------
  $("#del-btn").addEventListener("click", async () => {
    const pseudo = form.pseudo.value.trim();
    const password = form.password.value;
    if (!confirm(`Supprimer définitivement l'inscription de « ${pseudo} » ?`)) return;
    try {
      const ok = await DB.remove(pseudo, password);
      if (!ok) return say("#msg", "Rien à supprimer (pseudo ou mot de passe incorrect ?).", "err");
      localStorage.removeItem(KEY);
      form.reset();
      updateTrip("outbound");
      updateTrip("return_trip");
      syncPicks();
      $$(".certainty").forEach(updateCertHint);
      $("#del-btn").hidden = true;
      say("#msg", "Inscription supprimée.");
    } catch (err) {
      say("#msg", "Erreur : " + err.message, "err");
    }
  });

  // ---------- Au chargement ----------
  DB.requireAccess().then(loadSuggestions);
  const me = JSON.parse(localStorage.getItem(KEY) || "null");
  // On ne garde que le pseudo dans le navigateur, jamais le mot de passe.
  if (me && me.pseudo) {
    $("#lookup").open = true;
    $("#lk-pseudo").value = me.pseudo;
    if (me.email) localStorage.setItem(KEY, JSON.stringify({ pseudo: me.pseudo }));
  }
})();
