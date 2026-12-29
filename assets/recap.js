(function () {
  const C = window.HSC_CONFIG;
  const DB = window.HSC_DB;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  let all = [];
  let leg = "outbound";
  let tripFilter = ""; // "" = tous les moyens de transport

  const fmtDate = (iso) =>
    iso ? new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }) : "";
  const norm = (s) => String(s || "").trim().toLowerCase();
  // Recherche sûre : seules les clés propres comptent (pas "toString", "__proto__", …)
  const pick = (obj, k) => (typeof k === "string" && Object.hasOwn(obj, k) ? obj[k] : null);
  const tIcon = (t) => pick(TRANSPORTS, t)?.icon || "";
  const tLabel = (t) => pick(TRANSPORTS, t)?.label || "—";
  // Icône de certitude compacte (tableaux, listes)
  const certIcon = (c) => {
    const x = pick(CERTAINTY, c);
    return x ? ` <span class="cert-icon" title="${esc(x.label + " : " + x.hint)}">${esc(x.icon)}</span>` : "";
  };

  function mapsLink(trip, isReturn) {
    const venue = `${C.event.venue}, ${C.event.address}`;
    const origin = trip.from || (isReturn ? venue : "");
    const dest = trip.to || (isReturn ? "" : venue);
    if (!origin || !dest) return "";
    const url = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(dest)}&travelmode=driving`;
    return `<a href="${url}" target="_blank" rel="noopener">itinéraire ↗</a>`;
  }

  // ---------- Filtre ----------
  function filtered() {
    const q = norm($("#search").value);
    if (!q) return all;
    return all.filter((r) => norm(JSON.stringify(r)).includes(q));
  }

  // ---------- Stats ----------
  function renderStats(rows) {
    const seats = rows.reduce((n, r) => n + (r.outbound?.transport === "voiture" ? Number(r.outbound.seats) || 0 : 0), 0);
    const byT = new Map();
    rows.forEach((r) => pick(TRANSPORTS, r.outbound?.transport) && byT.set(r.outbound.transport, (byT.get(r.outbound.transport) || 0) + 1));
    const hotels = new Set(rows.map((r) => norm(r.hotel_name)).filter(Boolean)).size;
    const peak = C.days.map((d) => rows.filter((r) => (r.days || []).includes(d.id)).length);
    const max = Math.max(0, ...peak);
    const stat = (v, l) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;
    const transports = [...byT].sort((a, b) => b[1] - a[1])
      .map(([t, n]) => `<span class="chip static" title="${esc(tLabel(t))}">${tIcon(t)} ${n}</span>`).join("");
    $("#stats").innerHTML =
      stat(rows.length, "inscrit·e·s") +
      stat(max, "max. le même jour") +
      stat(seats, "places libres en voiture à l'aller") +
      stat(hotels, "logements différents") +
      `<div class="stat stat-wide"><div class="chips">${transports || '<span class="muted">—</span>'}</div><span>moyens de transport à l'aller</span></div>`;
  }

  // ---------- Présence ----------
  function renderPresence(rows) {
    const t = $("#presence");
    if (!rows.length) { t.innerHTML = `<tr><td class="muted">Personne pour l'instant.</td></tr>`; return; }
    // Colonnes dans l'ordre chronologique : nuit du 7 au 8, jour 8, nuit du 8 au 9, …
    // (une nuit a pour id la date du soir : elle vient juste après le jour du même id)
    const cols = [
      ...C.days.map((d) => ({ kind: "day", field: "days", id: d.id, sort: d.id + "1", label: d.label, hint: d.hint })),
      ...C.nights.map((n) => ({ kind: "night", field: "nights", id: n.id, sort: n.id + "2", label: n.label })),
    ].sort((a, b) => a.sort.localeCompare(b.sort));
    const has = (r, c) => (r[c.field] || []).includes(c.id);
    const head =
      `<thead><tr><th>Pseudo</th>` +
      cols
        .map((c) =>
          c.kind === "day"
            ? `<th class="day" title="${esc(c.hint || "")}">☀️<br>${esc(c.label)}</th>`
            : `<th class="night" title="Nuit ${esc(c.label)}">🌙<br>${esc(c.label).replace(/\s*→\s*/, "<br>→ ")}</th>`
        )
        .join("") +
      `</tr></thead>`;
    const body = rows
      .map(
        (r) =>
          `<tr><th class="who">${esc(r.pseudo)}${certIcon(r.presence_certainty)}</th>` +
          cols.map((c) => `<td class="${c.kind} ${has(r, c) ? "yes" : ""}">${has(r, c) ? (c.kind === "day" ? "✓" : "🌙") : ""}</td>`).join("") +
          `</tr>`
      )
      .join("");
    // Totaux : intensité de couleur selon le nombre de présents (classe lvl-0 à lvl-4)
    const totals = cols.map((c) => rows.filter((r) => has(r, c)).length);
    const top = Math.max(1, ...totals);
    const foot =
      `<tfoot><tr><th>Total</th>` +
      totals.map((n, i) => `<td class="${cols[i].kind} tot lvl-${n ? Math.ceil((n / top) * 4) : 0}">${n}</td>`).join("") +
      `</tr></tfoot>`;
    t.innerHTML = head + `<tbody>${body}</tbody>` + foot;
  }

  // ---------- Covoiturage ----------
  function renderCarpool(rows) {
    const out = [];
    for (const [key, title] of [["outbound", "Aller"], ["return_trip", "Retour"]]) {
      const drivers = rows.filter((r) => r[key]?.transport === "voiture");
      const passengers = rows.filter((r) => r[key]?.transport === "covoit");
      if (!drivers.length && !passengers.length) continue;
      const cards = drivers
        .map((r) => {
          const t = r[key];
          const pax = passengers.filter((p) => norm(p[key].driver) === norm(r.pseudo));
          const seats = Number(t.seats) || 0;
          const left = Math.max(0, seats - pax.length);
          return `<div class="mini">
            <div class="mini-head"><b>🚗 ${esc(r.pseudo)}${certIcon(t.certainty)}</b>
              <span class="badge ${left ? "ok" : ""}">${left} / ${seats} place${seats > 1 ? "s" : ""} libre${left > 1 ? "s" : ""}</span></div>
            <div>${esc(t.from || (key === "return_trip" ? "Neuss" : "?"))} → ${esc(t.to || (key === "outbound" ? "Neuss" : "?"))} ${mapsLink(t, key === "return_trip")}</div>
            <div class="muted">${esc(fmtDate(t.date))} ${t.dep_time ? "· départ " + esc(t.dep_time) : ""} ${t.arr_time ? "· arrivée ~" + esc(t.arr_time) : ""}</div>
            ${t.via ? `<div class="muted">via ${esc(t.via)}</div>` : ""}
            ${pax.length ? `<div>Passagers : ${pax.map((p) => esc(p.pseudo)).join(", ")}</div>` : ""}
          </div>`;
        })
        .join("");
      const lonely = passengers.filter((p) => !drivers.some((d) => norm(d.pseudo) === norm(p[key].driver)));
      const seeking = lonely.length
        ? `<div class="mini seeking"><b>🙋 Cherchent une place</b><ul>${lonely
            .map((p) => `<li><b>${esc(p.pseudo)}</b>${certIcon(p[key].certainty)}${p[key].from ? " depuis " + esc(p[key].from) : ""}${p[key].date ? ", " + esc(fmtDate(p[key].date)) : ""}${p[key].driver ? ` <span class="muted">(${esc(p[key].driver)})</span>` : ""}</li>`)
            .join("")}</ul></div>`
        : "";
      out.push(`<h3>${title}</h3><div class="minis">${cards}${seeking}</div>`);
    }
    $("#carpool").innerHTML = out.join("") || `<p class="muted">Aucun trajet en voiture pour l'instant.</p>`;
  }

  // ---------- Trajets ----------
  // Trajets classés par date (puis heure de départ), filtrables par moyen de transport
  function renderTrips(rows) {
    const isReturn = leg === "return_trip";
    const withTrip = rows.filter((r) => pick(TRANSPORTS, r[leg]?.transport));
    const without = rows.filter((r) => !pick(TRANSPORTS, r[leg]?.transport));

    // Filtres : uniquement les moyens de transport présents
    const counts = new Map();
    withTrip.forEach((r) => counts.set(r[leg].transport, (counts.get(r[leg].transport) || 0) + 1));
    if (tripFilter && !counts.has(tripFilter)) tripFilter = "";
    $("#trip-filters").innerHTML = counts.size > 1
      ? `<button type="button" class="chip" data-filter="" aria-pressed="${!tripFilter}">Tous <b>${withTrip.length}</b></button>` +
        Object.keys(TRANSPORTS).filter((t) => counts.has(t))
          .map((t) => `<button type="button" class="chip" data-filter="${t}" aria-pressed="${tripFilter === t}">${tIcon(t)} ${esc(tLabel(t))} <b>${counts.get(t)}</b></button>`)
          .join("")
      : "";
    $$("#trip-filters [data-filter]").forEach((b) =>
      b.addEventListener("click", () => { tripFilter = b.dataset.filter; renderTrips(filtered()); })
    );

    const shown = withTrip
      .filter((r) => !tripFilter || r[leg].transport === tripFilter)
      .sort((a, b) => `${a[leg].date || "9"}${a[leg].dep_time || "99"}`.localeCompare(`${b[leg].date || "9"}${b[leg].dep_time || "99"}`));

    const byDate = new Map();
    shown.forEach((r) => {
      const d = r[leg].date || "";
      if (!byDate.has(d)) byDate.set(d, []);
      byDate.get(d).push(r);
    });

    let html = [...byDate]
      .map(([d, list]) => {
        const title = d ? fmtDate(d) : "Date non précisée";
        const items = list
          .map((r) => {
            const x = r[leg];
            const t = x.transport;
            const from = x.from || (isReturn ? "Neuss" : "");
            const to = x.to || (isReturn ? "" : "Neuss");
            const details = [
              x.via && `via ${esc(x.via)}`,
              t === "voiture" && x.seats != null && `${esc(x.seats)} place(s) libre(s)`,
              x.driver && `avec ${esc(x.driver)}`,
              x.transfer && `transfert : ${esc(x.transfer)}`,
              x.notes && `<i>${esc(x.notes)}</i>`,
              t === "voiture" && mapsLink(x, isReturn),
            ].filter(Boolean).join(" · ");
            return `<div class="trip-row">
              <div class="trip-icon" title="${esc(tLabel(t))}">${tIcon(t)}</div>
              <div class="trip-main">
                <div class="trip-who"><b>${esc(r.pseudo)}</b>${certIcon(x.certainty)}${x.number ? ` <span class="tag">${esc(x.number)}</span>` : ""}</div>
                <div class="trip-route">
                  <span>${esc(from || "?")}${x.dep_time ? ` <b>${esc(x.dep_time)}</b>` : ""}</span>
                  <span class="arrow">→</span>
                  <span>${esc(to || "?")}${x.arr_time ? ` <b>${esc(x.arr_time)}</b>` : ""}</span>
                </div>
                ${details ? `<div class="trip-details muted">${details}</div>` : ""}
              </div>
            </div>`;
          })
          .join("");
        return `<div class="trip-day"><h3>${esc(title)} <span class="muted">(${list.length})</span></h3>${items}</div>`;
      })
      .join("");
    if (without.length) html += `<p class="muted">Pas encore renseigné : ${without.map((r) => esc(r.pseudo)).join(", ")}</p>`;
    $("#trips").innerHTML = html || `<p class="muted">Aucun trajet pour l'instant.</p>`;
  }

  // ---------- Hôtels ----------
  // Nuits consécutives résumées : ["2027-04-07","2027-04-08"] -> "mer. 7 → ven. 9 avr."
  const DAY = 86400000;
  const toDate = (iso) => new Date(iso + "T12:00:00");
  const dayFmt = (d, withMonth) =>
    d.toLocaleDateString("fr-FR", withMonth ? { weekday: "short", day: "numeric", month: "short" } : { weekday: "short", day: "numeric" });
  function nightsSummary(nights) {
    const ds = [...new Set(nights || [])].filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort().map(toDate);
    if (!ds.length) return "aucune nuit indiquée";
    const runs = [];
    ds.forEach((d) => {
      const last = runs[runs.length - 1];
      if (last && Math.round((d - last.end) / DAY) === 1) last.end = d;
      else runs.push({ start: d, end: d });
    });
    const ranges = runs.map((r) => `${dayFmt(r.start)} → ${dayFmt(new Date(+r.end + DAY), true)}`).join(", ");
    return `${ds.length} nuit${ds.length > 1 ? "s" : ""} · ${ranges}`;
  }
  const isPartnerHotel = (name) => (C.hotels || []).some((h) => norm(h) === norm(name));

  function renderHotels(rows) {
    const groups = new Map();
    rows.forEach((r) => {
      const k = norm(r.hotel_name) || "";
      if (!groups.has(k)) groups.set(k, { name: r.hotel_name, address: r.hotel_address, people: [] });
      const g = groups.get(k);
      if (!g.address && r.hotel_address) g.address = r.hotel_address;
      // garde l'orthographe la plus « soignée » (avec majuscules)
      const caps = (s) => (String(s || "").match(/[A-ZÀ-Ý]/g) || []).length;
      if (caps(r.hotel_name) > caps(g.name)) g.name = r.hotel_name;
      g.people.push(r);
    });
    const none = groups.get("");
    groups.delete("");
    const cards = [...groups.values()]
      .sort((a, b) => b.people.length - a.people.length)
      .map((g) => {
        const q = encodeURIComponent([g.name, g.address].filter(Boolean).join(", "));
        return `<div class="mini">
          <div class="mini-head"><b>🏨 ${esc(g.name)}</b><span class="badge" title="personnes">${g.people.length} 👤</span></div>
          <div class="muted small">
            ${isPartnerHotel(g.name) ? '<span class="badge info">🚐 navette TaKeTV</span> ' : ""}
            ${g.address ? esc(g.address) + " · " : ""}<a href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener">carte ↗</a>
          </div>
          <ul class="people">${g.people
            .map(
              (p) =>
                `<li><div><b>${esc(p.pseudo)}</b>${certIcon(p.hotel_certainty)}${p.room_share ? ' <span class="badge ok">cherche coloc</span>' : ""}</div>
                  <div class="muted small">${esc(nightsSummary(p.nights))}</div></li>`
            )
            .join("")}</ul>
        </div>`;
      })
      .join("");
    const share = rows.filter((r) => r.room_share);
    let html = `<div class="minis">${cards}</div>`;
    if (share.length) html += `<p>🛏️ Cherchent à partager une chambre : ${share.map((r) => `<b>${esc(r.pseudo)}</b>`).join(", ")}</p>`;
    if (none) html += `<p class="muted">Logement pas encore renseigné : ${none.people.map((r) => esc(r.pseudo)).join(", ")}</p>`;
    $("#hotels").innerHTML = cards || none ? html : `<p class="muted">Aucun logement renseigné.</p>`;
  }

  // ---------- Remarques ----------
  function renderNotes(rows) {
    const n = rows.filter((r) => r.notes);
    $("#notes").innerHTML = n.length
      ? `<ul class="notes">${n.map((r) => `<li><b>${esc(r.pseudo)}</b> : ${esc(r.notes)}</li>`).join("")}</ul>`
      : `<p class="muted">Aucune remarque.</p>`;
  }

  function render() {
    const rows = filtered();
    renderStats(rows);
    renderPresence(rows);
    renderCarpool(rows);
    renderTrips(rows);
    renderHotels(rows);
    renderNotes(rows);
  }

  // ---------- Export CSV ----------
  function exportCsv() {
    const certTxt = (c) => pick(CERTAINTY, c)?.label || "";
    // Anti-injection de formules (Excel, LibreOffice) : une cellule qui commence
    // par = + - @ ou une tabulation est préfixée par une apostrophe.
    const cell = (v) => {
      let s = String(v ?? "");
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return `"${s.replace(/"/g, '""')}"`;
    };
    const tripCols = ["certainty", "transport", "date", "from", "dep_time", "to", "arr_time", "number", "via", "seats", "driver", "transfer", "notes"];
    const tripVal = (t, c) => (c === "transport" ? tLabel(t?.[c]) : c === "certainty" ? certTxt(t?.[c]) : t?.[c] ?? "");
    const header = [
      "pseudo",
      "certitude présence",
      ...C.days.map((d) => "jour " + d.label),
      ...C.nights.map((n) => "nuit " + n.label),
      ...tripCols.map((c) => "aller " + c),
      ...tripCols.map((c) => "retour " + c),
      "hotel", "adresse hotel", "certitude hotel", "cherche coloc", "remarques",
    ];
    const lines = filtered().map((r) => [
      r.pseudo,
      certTxt(r.presence_certainty),
      ...C.days.map((d) => ((r.days || []).includes(d.id) ? "x" : "")),
      ...C.nights.map((n) => ((r.nights || []).includes(n.id) ? "x" : "")),
      ...tripCols.map((c) => tripVal(r.outbound, c)),
      ...tripCols.map((c) => tripVal(r.return_trip, c)),
      r.hotel_name || "", r.hotel_address || "", certTxt(r.hotel_certainty), r.room_share ? "oui" : "", r.notes || "",
    ]);
    const csv = [header, ...lines]
      .map((l) => l.map(cell).join(";"))
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = "hsc30-recap.csv";
    a.click();
  }

  // ---------- Init ----------
  $("#legend").innerHTML = Object.values(CERTAINTY)
    .map((c) => `<span title="${esc(c.hint)}">${c.icon} ${esc(c.label)}</span>`)
    .join("");
  $("#search").addEventListener("input", render);
  $("#csv").addEventListener("click", exportCsv);
  $$(".tab").forEach((b) =>
    b.addEventListener("click", () => {
      $$(".tab").forEach((x) => x.classList.toggle("active", x === b));
      leg = b.dataset.leg;
      renderTrips(filtered());
    })
  );

  DB.requireAccess()
    .then(() => DB.list())
    .then((rows) => {
      all = rows || [];
      render();
    })
    .catch((e) => {
      $("#msg").textContent = "Impossible de charger les données : " + e.message;
      $("#msg").className = "msg err";
    });
})();
