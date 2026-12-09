// DB Info Plus Card - fork of DB Info Card (MIT, https://github.com/EiS94/db-info-card)
// adds: mode "results" (journey planner results with a bell per connection)
//       mode "saved"   (pinned trips of DB Info Plus, selectable per card, grouped)
// Works with the DB Info Plus integration (fork of https://github.com/EiS94/db_info)

// Everything inserted into innerHTML goes through this
function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const SKINS = ["default", "db", "db-compact"];

const PLUS_CSS = `
  .dbp-actions { display: flex; align-items: center; gap: 2px; margin-left: 6px; flex: 0 0 auto; }
  .dbp-btn { border: none; background: none; color: var(--secondary-text-color); cursor: pointer; padding: 2px; font: inherit; line-height: 1; }
  .dbp-btn.dbp-on { color: var(--primary-color); }
  .dbp-btn.dbp-confirm { color: #fff; background: var(--db-info-red, #ec0016); border-radius: 6px; padding: 4px 8px; font-weight: 700; font-size: .85em; }
  .dbp-days { color: var(--secondary-text-color); font-size: .85em; font-weight: 700; white-space: nowrap; margin-right: 2px; }
  .dbp-status { margin-top: 6px; font-size: .85em; font-weight: 700; }
  .dbp-ok { color: var(--db-info-ontime-color, #408335); }
  .dbp-warn { color: var(--warning-color, #c75f00); }
  .dbp-err { color: var(--db-info-red, #ec0016); }
  .dbp-leave { color: var(--secondary-text-color); }
  .dbp-next { font-weight: 400; color: var(--secondary-text-color); }
  .dbp-near { color: var(--primary-color); margin-top: 2px; }
  .dbp-group { margin: 14px 16px 0; padding: 4px 0; font-weight: 700; color: var(--primary-color); border-bottom: 2px solid var(--primary-color); }
  .dbp-query { padding: 12px 16px 8px; border-bottom: 1px solid var(--divider-color); }
  .dbp-route { font-weight: 700; font-size: 1.05em; }
  .dbp-when { color: var(--secondary-text-color); font-size: .9em; }
  .dbp-busy { color: var(--primary-color); font-weight: 700; margin-left: 6px; }
  .dbp-overlay { position: fixed; inset: 0; z-index: 999; background: rgba(0,0,0,.55); display: flex; align-items: center; justify-content: center; padding: 16px; }
  .dbp-dialog { background: var(--card-background-color, #1c1c1c); color: var(--primary-text-color); border-radius: 16px; padding: 18px 18px 14px; width: 100%; max-width: 380px; box-shadow: 0 10px 40px rgba(0,0,0,.5); display: flex; flex-direction: column; gap: 10px; }
  .dbp-dt { font-size: 1.2em; font-weight: 700; }
  .dbp-ds { color: var(--secondary-text-color); font-size: .9em; margin-top: -6px; }
  .dbp-dialog label { display: flex; flex-direction: column; gap: 4px; font-size: .85em; color: var(--secondary-text-color); }
  .dbp-dialog input:not([type=checkbox]) { font: inherit; font-size: 1.1em; color: var(--primary-text-color); background: var(--secondary-background-color, rgba(128,128,128,.15)); border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px 10px; }
  .dbp-dialog label.dbp-chk { flex-direction: row; align-items: center; gap: 10px; font-size: .95em; color: var(--primary-text-color); }
  .dbp-dialog label.dbp-chk input { width: 20px; height: 20px; }
  .dbp-da { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
  .dbp-da button { border: none; border-radius: 8px; padding: 8px 14px; background: transparent; color: var(--primary-color); font: inherit; font-weight: 700; cursor: pointer; }
  .dbp-da button.dbp-pri { background: var(--primary-color); color: var(--text-primary-color, #fff); }
`;


// The integration sends "Problems" as str(TrainProblem.X)
const PROBLEM_TEXTS = {
  DELAY: "Verspätung",
  CANCELED: "Fällt aus",
  STOP_NOT_APPLICABLE: "Halt entfällt",
  CHANGE_NOT_ACCESSIBLE: "Anschluss gefährdet",
};

// The integration sends "Details" as str(list) (Python repr, mostly single
// quotes, double quotes for strings containing an apostrophe). Convert that
// to JSON by re-encoding every string literal instead of blindly swapping quotes.
function pythonLiteralToJson(text) {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "'" || ch === '"') {
      let str = "";
      i++;
      while (i < text.length && text[i] !== ch) {
        if (text[i] === "\\" && i + 1 < text.length) {
          const n = text[i + 1];
          if (n === "x" || n === "u" || n === "U") {
            const len = n === "x" ? 2 : n === "u" ? 4 : 8;
            str += String.fromCodePoint(parseInt(text.substr(i + 2, len), 16));
            i += 2 + len;
            continue;
          }
          str += { n: "\n", t: "\t", r: "\r" }[n] ?? n;
          i += 2;
          continue;
        }
        str += text[i++];
      }
      if (i >= text.length) throw new Error("Unterminated string");
      out += JSON.stringify(str);
      i++;
      continue;
    }
    const word = /^(None|True|False)\b/.exec(text.slice(i, i + 6));
    if (word && !/\w/.test(text[i - 1] || "")) {
      out += { None: "null", True: "true", False: "false" }[word[1]];
      i += word[1].length;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

class DbInfoPlusCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    // Key (name + planned departure) of the expanded connection, so the
    // details stay with the connection when the list shifts
    this._expandedKey = null;
    this._lastStates = null;
    this.shadowRoot.addEventListener("click", (e) => {
      const act = e.target.closest("[data-action]");
      if (act) { e.stopPropagation(); this._action(act); return; }
      if (e.target.closest(".dbp-dialog")) return;
      const row = e.target.closest(".main-row");
      if (row) this._toggle(row.getAttribute("data-key"));
    });
  }

  setConfig(config) {
    if (config.mode === "results" || config.mode === "saved") {
      this._config = {
        skin: "db",
        show_start: true,
        show_problems: true,
        delay_threshold: 2,
        max_connections: config.mode === "results" ? 10 : 50,
        hide_city: "",
        ...config,
      };
      if (this._config.skin === "default") this._config.skin = "db";
      this._lastStates = null;
      if (this._hass) this.hass = this._hass;
      return;
    }
    if (!config.entity_prefix) {
      if (config.entities || config.category) return this.setConfig({ ...config, mode: "saved" });
      throw new Error("Bitte 'entity_prefix' angeben, z.B. sensor.home_hbf_verbindung_");
    }
    // Optionale Spalten: show_start (default: true), show_problems (default: false), delay_threshold (default: 5), hide_city (default: "")
    // skin: "default" (table), "db" (layout modelled on bahn.de) or
    // "db-compact" (db look, collapsed rows as small as in the table)
    this._config = {
      skin: "default",
      show_start: true,
      show_problems: false,
      delay_threshold: 5,
      max_connections: 5,
      hide_city: "",
      ...config
    };
    this._lastStates = null;
    // goes through the hass setter, so the sensor snapshot matches the new prefix
    if (this._hass) this.hass = this._hass;
  }

  // hass is set on every state change in Home Assistant -> only re-render
  // when one of our own sensors changed (state objects are replaced on change)
  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const states = this._watchedStates(hass);
    if (this._dialog) { this._pendingRender = true; return; }
    const last = this._lastStates;
    // the default skin picks its status colours by light/dark mode
    const dark = !!(hass.themes && hass.themes.darkMode);
    if (last && dark === this._dark && last.length === states.length && states.every((s, i) => s === last[i])) return;
    this._lastStates = states;
    this._dark = dark;
    this._render();
  }

  _toggle(key) {
    this._expandedKey = this._expandedKey === key ? null : key;
    // Only toggle classes, so the CSS transition can run
    this.shadowRoot.querySelectorAll(".main-row").forEach(row => {
      const open = row.getAttribute("data-key") === this._expandedKey;
      row.querySelector(".expand-cell").textContent = open ? "▴" : "▾";
      row.nextElementSibling.querySelector(".detail-wrap").classList.toggle("wrap-open", open);
    });
  }

  // Arrival stop and time are part of the key: the same train can show up
  // twice with different stops to get off (e.g. two bus stops near the destination)
  _connectionKey(attr) {
    return [attr.Name, attr.Departure, attr["Departure Time"], attr.Arrival, attr["Arrival Time"]].join("|");
  }

  _parseDetails(details) {
    if (typeof details === "string") {
      try {
        details = JSON.parse(details);
      } catch (e) {
        try {
          details = JSON.parse(pythonLiteralToJson(details));
        } catch (e2) {
          console.warn("db-info-card: Details konnten nicht gelesen werden", e2);
          details = [];
        }
      }
    }
    return Array.isArray(details) ? details : [];
  }

  _problem(raw) {
    if (!raw || raw === "null" || raw === "None") return null;
    const code = String(raw).replace(/^TrainProblem\./, "");
    return { code, text: PROBLEM_TEXTS[code] || String(raw) };
  }

  _icon(name) {
    if (!name) return "🚌";
    // search the whole name: the integration also sends e.g. "Regionalzug RE9"
    if (/\b(ICE|ECE|IC|EC|EN|NJ|RJX?|TGV|FLX)\s*\d|\b(ICE|TGV)\b|Fernzug|Intercity/.test(name)) return "🚄";
    if (/\bU\s*\d|U-Bahn/.test(name)) return "🚇";
    if (/\b(STR|Tram)\b|Straßenbahn|Stadtbahn/i.test(name)) return "🚊";
    if (/\b(RE|RB|IRE|MEX|S)\s*\d|\b(RE|RB|IRE|MEX)\b|S-Bahn|Regionalzug|Regionalexpress|Regionalbahn/.test(name)) return "🚆";
    if (/Fähre|\bF\s*\d/.test(name)) return "⛴️";
    return "🚌";
  }

  _delayClass(delay) {
    return delay >= this._config.delay_threshold ? "delay-late" : "delay-slight";
  }

  // The integration sends "2026-08-19T19:59:00+0200" (offset without colon),
  // which Safari/iOS can't parse -> normalize to "+02:00" first
  _parseDate(isoString) {
    if (!isoString) return null;
    const normalized = String(isoString).replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
    const d = new Date(normalized);
    return isNaN(d.getTime()) ? null : d;
  }

  _formatTime(isoString) {
    const d = this._parseDate(isoString);
    if (!d) return null;
    return d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  }

  _delayMinutes(planned, real) {
    const p = this._parseDate(planned);
    const r = this._parseDate(real);
    if (!p || !r) return 0;
    return Math.round((r - p) / 60000);
  }

  _renderTimeCell(planned, real, threshold) {
    const pt = this._formatTime(planned);
    const rt = this._formatTime(real);
    const delay = this._delayMinutes(planned, real);

    // No estimated data -> show nothing
    if (!pt) return `<span class="t-none">–</span>`;

    // no realtime data -> estimated data in default font color
    if (!rt) {
      return `<span>${pt}</span>`;
    }

    // realtime data available: check delay
    if (delay >= threshold) {
      return `<span class="t-planned">${pt}</span><span class="t-real t-late">${rt}</span>`;
    } else if (pt === rt) {
      return `<span class="t-ontime">${pt}</span>`;
    } else {
      return `<span class="t-planned">${pt}</span><span class="t-real t-ontime">${rt}</span>`;
    }
  }

  // Banner while DB Info Plus does not fetch automatically (master or route switch off)
  _pausedHtml() {
    if (!this._hass || this._config.mode === "results") return "";
    const paused = this._watchedStates(this._hass).some(st => st && st.attributes && st.attributes.paused);
    if (!paused) return "";
    const de = String(this._hass.locale?.language || this._hass.language || "de").startsWith("de");
    const txt = de ? "Automatische Aktualisierung pausiert – letzter Stand" : "Automatic updates paused – last known data";
    return `<div style="display:flex;align-items:center;gap:8px;margin:0 16px 8px;padding:6px 10px;border-radius:8px;` +
      `background:rgba(255,152,0,.15);color:var(--warning-color,#ff9800);font-size:.88em;font-weight:600">` +
      `<ha-icon icon="mdi:pause-circle-outline" style="--mdc-icon-size:18px"></ha-icon><span>${txt}</span></div>`;
  }

  // States whose change means a re-render
  _watchedStates(hass) {
    const mode = this._config.mode;
    if (mode === "results") return [hass.states[this._resultsEntity(hass)]].filter(Boolean);
    if (mode === "saved") return this._savedStates(hass);
    const prefix = this._config.entity_prefix;
    return Object.keys(hass.states).filter(id => id.startsWith(prefix)).map(id => hass.states[id]);
  }

  _resultsEntity(hass) {
    hass = hass || this._hass;
    if (this._config.entity) return this._config.entity;
    const id = dbpFindEntity(hass, "results", null);
    if (id) return id;
    const st = Object.values(hass.states).find(x => x.attributes && x.attributes.db_info_plus_results);
    return st ? st.entity_id : "sensor.fahrtplaner_ergebnisse";
  }

  _allTrips(hass) {
    return Object.values(hass.states).filter(s => s.attributes && s.attributes.db_info_plus_trip);
  }

  // saved trips shown by this card: "entities" list, or "category" / "group" filter, or all
  _savedStates(hass) {
    const c = this._config;
    const list = v => (v === undefined || v === null || v === "" ? null : (Array.isArray(v) ? v : String(v).split(",")).map(x => String(x).trim().toLowerCase()).filter(Boolean));
    const ents = Array.isArray(c.entities) && c.entities.length ? c.entities.map(e => (typeof e === "string" ? e : e.entity)) : null;
    const cats = list(c.category), groups = list(c.group), nos = list(c.trips);
    if (!ents && !cats && !groups && !nos) return this._allTrips(hass);
    return this._allTrips(hass).filter(s => {
      const a = s.attributes;
      if (ents && ents.includes(s.entity_id)) return true;
      if (nos && nos.includes(String(a.trip_no))) return true;
      if ((cats || groups) &&
          (!cats || cats.includes(String(a.category || "").toLowerCase())) &&
          (!groups || groups.includes(String(a.group || "").toLowerCase()))) return true;
      return false;
    });
  }

  _getSensors() {
    if (this._config.mode === "results") {
      const st = this._hass.states[this._resultsEntity()];
      this._prefixFound = !!st;
      const conns = (st && st.attributes.connections) || [];
      return conns.slice(0, parseInt(this._config.max_connections) || 10)
        .map(c => ({ entity_id: `result_${c.index}`, attributes: c }));
    }
    if (this._config.mode === "saved") {
      this._prefixFound = true;
      const sensors = this._savedStates(this._hass).filter(s => this._departureTimestamp(s));
      sensors.sort((a, b) => (this._departureTimestamp(a) - this._departureTimestamp(b)) || (a.attributes.trip_no - b.attributes.trip_no));
      return sensors.slice(0, parseInt(this._config.max_connections) || 50);
    }
    const prefix = this._config.entity_prefix;
    const sensors = [];
    this._prefixFound = false;
    for (const entityId of Object.keys(this._hass.states)) {
      if (!entityId.startsWith(prefix)) continue;
      this._prefixFound = true;
      const sensor = this._hass.states[entityId];
      // Sensors without a connection (state "unknown", no attributes) are skipped
      if (!this._departureTimestamp(sensor)) continue;
      sensors.push(sensor);
    }
    // Comparator must never return NaN, otherwise the sort order is undefined
    // (an empty sensor used to push connection 1 to the end of the list)
    sensors.sort((a, b) =>
      (this._departureTimestamp(a) - this._departureTimestamp(b)) ||
      a.entity_id.localeCompare(b.entity_id, undefined, { numeric: true })
    );
    const max = Math.min(parseInt(this._config.max_connections) || 5, sensors.length);
    return sensors.slice(0, max);
  }

  _departureTimestamp(sensor) {
    const attr = sensor.attributes || {};
    const d = this._parseDate(attr["Departure Time Real"]) || this._parseDate(attr["Departure Time"]);
    return d ? d.getTime() : null;
  }

  // Realtime messages of a leg (db_info sends them as "Notes" in the details)
  _notes(seg) {
    return Array.isArray(seg.Notes)
      ? seg.Notes.filter(n => typeof n === "string" && n.trim())
      : [];
  }

  _renderSegment(seg) {
    if (seg.Name === "Fußweg") {
      return `
        <tr class="segment-walk-row">
          <td colspan="4" class="segment-walk-cell">🚶 Fußweg</td>
        </tr>`;
    }

    const depDelay = this._delayMinutes(seg["Departure Time"], seg["Departure Time Real"]);

    const depBadge = depDelay > 0
      ? `<span class="delay-badge ${this._delayClass(depDelay)}">+${depDelay} Min</span>`
      : "";

    const platformDep = seg["Departure Platform"]
      ? `<span class="platform">Gl.&nbsp;${esc(seg["Departure Platform"])}</span>` : "";
    const platformArr = seg["Arrival Platform"]
      ? `<span class="platform">Gl.&nbsp;${esc(seg["Arrival Platform"])}</span>` : "";

    // Train destination as shown on the platform display (db_info >= PR 29).
    // Skipped when it is the stop where you get off anyway.
    const dir = String(seg["Departure Direction"] || "").trim();
    const sameAsArrival = dir.toLowerCase() === String(seg.Arrival || "").trim().toLowerCase();
    const direction = dir && !sameAsArrival
      ? ` <span class="segment-direction">→&nbsp;${esc(dir)}</span>` : "";

    return `
      <tr class="segment-header-row">
        <td colspan="4" class="segment-name-cell">
          ${this._icon(seg.Name)} <strong>${esc(seg.Name || "–")}</strong>${direction}${depBadge ? "&nbsp;" + depBadge : ""}
        </td>
      </tr>
      <tr class="segment-stop-row">
        <td class="stop-label">Ab</td>
        <td class="stop-name">${esc(seg.Departure || "–")}</td>
        <td class="stop-time">${this._renderTimeCell(seg["Departure Time"], seg["Departure Time Real"], this._config.delay_threshold)}</td>
        <td class="stop-platform">${platformDep}</td>
      </tr>
      <tr class="segment-stop-row">
        <td class="stop-label">An</td>
        <td class="stop-name">${esc(seg.Arrival || "–")}</td>
        <td class="stop-time">${this._renderTimeCell(seg["Arrival Time"], seg["Arrival Time Real"], this._config.delay_threshold)}</td>
        <td class="stop-platform">${platformArr}</td>
      </tr>
      ${this._notes(seg).map(note => `
      <tr class="segment-note-row">
        <td></td>
        <td colspan="3" class="segment-note">${esc(note)}</td>
      </tr>`).join("")}`;
  }

  // hide_city accepts a comma-separated string ("Stuttgart, S-Feuerbach") or a YAML list
  _hideCities() {
    const raw = this._config.hide_city;
    const list = Array.isArray(raw) ? raw : String(raw || "").split(",");
    return list
      .map(c => String(c).trim().replace(/[\s,\-–\/]+$/, ""))
      .filter(c => c)
      // longest first, so "Darmstadt-Wixhausen" wins over "Darmstadt"
      .sort((a, b) => b.length - a.length);
  }

  _formatStart(departure) {
    if (!departure) return "–";
    // separators between city and stop name: "Darmstadt-Wixhausen", "Würzburg Hbf",
    // "Letzter Hieb, Würzburg", "Hbf (Würzburg)"
    const sep = "[\\s,\\-–\\/]+";
    for (const city of this._hideCities()) {
      const escaped = city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const result = departure
        .replace(new RegExp("^" + escaped + sep, "i"), "")
        .replace(new RegExp("(?:" + sep + escaped + "|\\s*\\(" + escaped + "\\))\\s*$", "i"), "")
        .trim();
      if (result && result !== departure) return result;
    }
    return departure;
  }

  // ---------------------------------------------------------------------
  // Skin "db": layout modelled on the connection list of bahn.de
  // ---------------------------------------------------------------------

  // Planned time, with the realtime value below it (green/red) if available
  _dbTime(planned, real, canceled) {
    const pt = this._formatTime(planned);
    if (!pt) return `<span class="db-t db-muted">–</span>`;
    if (canceled) return `<span class="db-t db-strike">${pt}</span>`;
    const rt = this._formatTime(real);
    if (!rt) return `<span class="db-t">${pt}</span>`;
    const late = this._delayMinutes(planned, real) >= this._config.delay_threshold;
    return `<span class="db-t">${pt}</span><span class="db-rt ${late ? "db-late" : "db-ontime"}">${rt}</span>`;
  }

  _segmentMinutes(seg) {
    const dep = this._parseDate(seg["Departure Time Real"]) || this._parseDate(seg["Departure Time"]);
    const arr = this._parseDate(seg["Arrival Time Real"]) || this._parseDate(seg["Arrival Time"]);
    if (!dep || !arr) return null;
    return Math.round((arr - dep) / 60000);
  }

  // Product class of a train name, used for the bahn.de colour coding.
  // Unknown names get no class and keep the neutral grey.
  _productClass(name) {
    if (!name) return "";
    // rail replacement service is named after its line, e.g. "Bus RE54"
    if (/^\s*Bus\b/i.test(name)) return "db-p-bus";
    if (/\b(ICE|ECE|TGV|RJX?|NJ|EN|FLX)\b|\b(ICE|ECE|TGV|RJX?|NJ|EN|FLX)\s*\d|Fernzug|Intercity-?Express/.test(name)) return "db-p-ice";
    if (/\b(IC|EC)\b|\b(IC|EC)\s*\d|Intercity|Eurocity/.test(name)) return "db-p-ic";
    if (/\bS\s*\d|S-Bahn/.test(name)) return "db-p-s";
    if (/\bU\s*\d|U-Bahn/.test(name)) return "db-p-u";
    if (/\b(STR|Tram)\b|Straßenbahn|Stadtbahn/i.test(name)) return "db-p-tram";
    if (/\b(RE|RB|IRE|MEX)\s*\d|\b(RE|RB|IRE|MEX)\b|Regionalzug|Regionalexpress|Regionalbahn/.test(name)) return "db-p-regio";
    if (/Fähre|Schiff|\bF\s*\d/.test(name)) return "db-p-ferry";
    if (/\b(AST|Taxi|Rufbus|Ruftaxi)\b/i.test(name)) return "db-p-taxi";
    if (/bus|\bSEV\b|^\s*\d+\s*$/i.test(name)) return "db-p-bus";
    return "";
  }

  // Bar with one block per leg, width proportional to its duration
  _dbProductBar(details) {
    const parts = details.map(seg => {
      if (seg.Name === "Fußweg") return `<span class="db-bar-walk" title="Fußweg">🚶</span>`;
      const grow = Math.max(this._segmentMinutes(seg) || 1, 1);
      // "RE54 (32884)" -> "RE54": the train number only costs space in the bar
      const label = String(seg.Name || "–").replace(/\s*\(\d+\)\s*$/, "");
      return `<span class="db-bar-leg ${this._productClass(seg.Name)}" style="flex-grow:${grow}" title="${esc(seg.Name || "")}">${esc(label)}</span>`;
    });
    return parts.length ? `<div class="db-bar">${parts.join("")}</div>` : "";
  }

  _dbPlatform(platform) {
    return platform ? `<span class="db-platform">Gl.&nbsp;${esc(platform)}</span>` : "";
  }

  _dbTrainRows(seg) {
    const dir = String(seg["Departure Direction"] || "").trim();
    const sameAsArrival = dir.toLowerCase() === String(seg.Arrival || "").trim().toLowerCase();
    const direction = dir && !sameAsArrival ? `<span class="db-direction">→&nbsp;${esc(dir)}</span>` : "";
    const mins = this._segmentMinutes(seg);
    const stop = (pos, name, planned, real, platform) => `
      <div class="db-row db-stop db-stop-${pos}">
        <div class="db-time">${this._dbTime(planned, real, false)}</div>
        <div class="db-rail"></div>
        <div class="db-station">${esc(name || "–")}</div>
        <div class="db-plat">${this._dbPlatform(platform)}</div>
      </div>`;
    return `
      ${stop("dep", seg.Departure, seg["Departure Time"], seg["Departure Time Real"], seg["Departure Platform"])}
      <div class="db-row db-leg">
        <div class="db-time">${mins > 0 ? `<span class="db-legdur">${mins}&nbsp;min</span>` : ""}</div>
        <div class="db-rail"></div>
        <div class="db-leginfo">
          <span class="db-chip ${this._productClass(seg.Name)}">${esc(seg.Name || "–")}</span>${direction}
          ${this._notes(seg).map(note => `<div class="db-note">${esc(note)}</div>`).join("")}
        </div>
        <div class="db-plat"></div>
      </div>
      ${stop("arr", seg.Arrival, seg["Arrival Time"], seg["Arrival Time Real"], seg["Arrival Platform"])}`;
  }

  _dbTransferRow(prev, next, walk) {
    let mins = null;
    if (prev && next) {
      const arr = this._parseDate(prev["Arrival Time Real"]) || this._parseDate(prev["Arrival Time"]);
      const dep = this._parseDate(next["Departure Time Real"]) || this._parseDate(next["Departure Time"]);
      if (arr && dep && dep >= arr) mins = Math.round((dep - arr) / 60000);
    }
    const label = walk ? "🚶 Fußweg" : "Umstieg";
    return `
      <div class="db-row db-transfer">
        <div class="db-time"></div>
        <div class="db-rail"></div>
        <div class="db-transfer-text">${label}${mins !== null ? ` · ${mins}&nbsp;min Umstiegszeit` : ""}</div>
        <div class="db-plat"></div>
      </div>`;
  }

  _dbTimeline(details) {
    const out = [];
    let prev = null;
    let walk = false;
    for (const seg of details) {
      if (seg.Name === "Fußweg") { walk = true; continue; }
      if (prev || walk) out.push(this._dbTransferRow(prev, seg, walk));
      out.push(this._dbTrainRows(seg));
      prev = seg;
      walk = false;
    }
    if (walk) out.push(this._dbTransferRow(prev, null, true));
    return out.join("");
  }

  // One-line variant for the compact skin: like the default skin, the realtime
  // value replaces the planned time instead of being stacked below it
  _dbCompactTime(planned, real, canceled) {
    const pt = this._formatTime(planned);
    if (!pt) return `<span class="db-t db-muted">–</span>`;
    if (canceled) return `<span class="db-t db-strike">${pt}</span>`;
    const rt = this._formatTime(real);
    if (!rt) return `<span class="db-t">${pt}</span>`;
    if (pt === rt) return `<span class="db-t db-ontime">${pt}</span>`;
    const late = this._delayMinutes(planned, real) >= this._config.delay_threshold;
    return `<span class="dbc-planned">${pt}</span><span class="db-t ${late ? "db-late" : "db-ontime"}">${rt}</span>`;
  }

  // compact: collapsed rows are as tall as those of the default skin
  _renderDbSkin(sensors, compact = false) {
    const title = this._config.title || "";

    const rowsList = sensors.map(sensor => {
      const attr = sensor.attributes;
      const key = this._connectionKey(attr);
      const isExpanded = this._expandedKey === key;
      const details = this._parseDetails(attr.Details || []);
      const problem = this._problem(attr.Problems);
      const canceled = !!problem && problem.code === "CANCELED";
      const firstTrain = details.find(seg => seg.Name !== "Fußweg");

      const transfers = attr.Transfers !== undefined && attr.Transfers !== null
        ? `${esc(attr.Transfers)}&nbsp;${Number(attr.Transfers) === 1 ? "Umstieg" : "Umstiege"}` : "";
      const meta = [attr.Duration ? esc(attr.Duration) : "", transfers].filter(Boolean).join(`<span class="db-sep">|</span>`);

      const start = this._config.show_start
        ? `<span class="db-start">${esc(this._formatStart(attr.Departure))}</span>${this._dbPlatform(firstTrain && firstTrain["Departure Platform"])}`
        : "";
      // a cancellation is always shown, other warnings only with show_problems
      const notice = problem && (canceled || this._config.show_problems)
        ? `<div class="db-notice${canceled ? " db-notice-error" : ""}">${esc(problem.text)}</div>` : "";
      const detailNotice = problem && !canceled && !this._config.show_problems
        ? `<div class="db-notice db-notice-detail">${esc(problem.text)}</div>` : "";

      if (compact) {
        const warn = problem && (canceled || this._config.show_problems)
          ? `<span class="dbc-warn${canceled ? " db-notice-error" : ""}" title="${esc(problem.text)}">⚠</span>` : "";
        return `
        <div class="db-conn${canceled ? " db-canceled" : ""}">
          <div class="main-row db-head dbc-head" data-key="${esc(key)}">
            ${this._config.show_start ? `<div class="dbc-start">${esc(this._formatStart(attr.Departure))}</div>` : ""}
            <div class="dbc-times">
              <span class="db-tcol">${this._dbCompactTime(attr["Departure Time"], attr["Departure Time Real"], canceled)}</span>
              <span class="db-dash">–</span>
              <span class="db-tcol">${this._dbCompactTime(attr["Arrival Time"], attr["Arrival Time Real"], canceled)}</span>
            </div>
            ${this._dbProductBar(details) || `<div class="db-bar"></div>`}
            ${attr.Duration ? `<div class="dbc-dur">${esc(attr.Duration)}</div>` : ""}
            ${warn}
            ${this._plusActions(attr, sensor)}
            <div class="expand-cell">${isExpanded ? "▴" : "▾"}</div>
          </div>
          <div class="db-detail">
            <div class="detail-wrap${isExpanded ? " wrap-open" : ""}">
              <div class="detail-inner">
                <div class="db-timeline">
                  ${meta ? `<div class="dbc-meta">${meta}</div>` : ""}
                  ${problem ? `<div class="db-notice db-notice-detail${canceled ? " db-notice-error" : ""}">${esc(problem.text)}</div>` : ""}
                  ${this._dbTimeline(details)}
                </div>
              </div>
            </div>
          </div>
        </div>`;
      }

      return `
        <div class="db-conn${canceled ? " db-canceled" : ""}">
          <div class="main-row db-head" data-key="${esc(key)}">
            <div class="db-head-top">
              <div class="db-times">
                <span class="db-tcol">${this._dbTime(attr["Departure Time"], attr["Departure Time Real"], canceled)}</span>
                <span class="db-dash">–</span>
                <span class="db-tcol">${this._dbTime(attr["Arrival Time"], attr["Arrival Time Real"], canceled)}</span>
              </div>
              <div class="db-meta">${meta}${this._plusMeta(attr)}</div>
              ${this._plusActions(attr, sensor)}
            </div>
            ${this._dbProductBar(details)}
            ${notice}${this._plusStatus(attr)}
            <div class="db-head-bottom">
              <div class="db-from">${start}${this._plusLeave(attr)}</div>
              <div class="db-more">Details <span class="expand-cell">${isExpanded ? "▴" : "▾"}</span></div>
            </div>
          </div>
          <div class="db-detail">
            <div class="detail-wrap${isExpanded ? " wrap-open" : ""}">
              <div class="detail-inner">
                <div class="db-timeline">
                  ${detailNotice}
                  ${this._dbTimeline(details)}
                </div>
              </div>
            </div>
          </div>
        </div>`;
    });
    const rowsHtml = this._plusGroups(sensors, rowsList);

    const emptyHtml = (this._plusHeader() || "") + (sensors.length === 0
      ? `<div class="db-empty">${this._emptyText()}</div>` : "");

    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        ${PLUS_CSS}

        .db {
          --db-red: var(--db-info-red, #ec0016);
          --db-ontime: var(--db-info-ontime-color, #408335);
          --db-late: var(--db-info-late-color, #ec0016);
          --db-text: var(--primary-text-color, #282d37);
          --db-muted: var(--secondary-text-color, #646973);
          --db-line: var(--divider-color, #d7dce1);
          --db-fill: rgba(135, 140, 150, 0.22);
          --db-card: var(--ha-card-background, var(--card-background-color, #fff));
          color: var(--db-text);
          padding: 0 16px 4px 16px;
          line-height: 1.35;
        }
        .db-muted { color: var(--db-muted); }

        .db-conn { border-top: 1px solid var(--db-line); }
        .db-conn:first-child { border-top: none; }

        .db-head { padding: 12px 0 10px 0; cursor: pointer; }

        .db-head-top {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
        }
        .db-times { display: flex; align-items: flex-start; gap: 6px; }
        .db-tcol { display: flex; flex-direction: column; }
        .db-t { font-weight: 700; font-variant-numeric: tabular-nums; }
        .db-times .db-t, .db-dash { font-size: 1.25em; line-height: 1.2; }
        .db-dash { color: var(--db-text); }
        .db-rt { font-size: 0.85em; font-weight: 700; font-variant-numeric: tabular-nums; }
        .db-ontime { color: var(--db-ontime); }
        .db-late { color: var(--db-late); }
        .db-strike { text-decoration: line-through; color: var(--db-muted); }

        .db-meta {
          color: var(--db-muted);
          font-size: 0.9em;
          white-space: nowrap;
          padding-top: 0.25em;
        }
        .db-sep { margin: 0 0.5em; color: var(--db-line); }

        /* Product bar */
        .db-bar { display: flex; gap: 3px; margin-top: 10px; }
        .db-bar-leg {
          flex: 1 1 0;
          min-width: max-content;
          background: var(--db-fill);
          border-radius: 4px;
          padding: 3px 8px;
          font-size: 0.8em;
          font-weight: 700;
          text-align: center;
          white-space: nowrap;
        }
        .db-bar-walk {
          flex: 0 0 auto;
          padding: 3px 2px;
          font-size: 0.8em;
          border-bottom: 2px dotted var(--db-muted);
        }
        .db-canceled .db-bar-leg { text-decoration: line-through; opacity: 0.55; }

        /* Product colours as on bahn.de. The faint outline keeps the dark
           long-distance blocks visible on dark themes. */
        .db [class*="db-p-"] {
          background: var(--db-p);
          color: #fff;
          box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.16);
        }
        .db-p-ice   { --db-p: #282d37; }
        .db-p-ic    { --db-p: #646973; }
        .db-p-regio { --db-p: #878c96; }
        .db-p-s     { --db-p: #408335; }
        .db-p-u     { --db-p: #1455c0; }
        .db-p-tram  { --db-p: #a9455d; }
        .db-p-bus   { --db-p: #814997; }
        .db-p-ferry { --db-p: #309fd1; }
        .db .db-p-taxi { --db-p: #ffd800; color: #282d37; }

        .db-notice {
          margin-top: 8px;
          font-size: 0.85em;
          font-weight: 700;
          color: var(--warning-color, #c75f00);
        }
        .db-notice::before { content: "⚠ "; }
        .db-notice-error { color: var(--db-red); }
        .db-notice-detail { margin: 0 0 10px 0; }

        .db-head-bottom {
          display: flex;
          justify-content: space-between;
          align-items: baseline;
          gap: 12px;
          margin-top: 8px;
          font-size: 0.9em;
        }
        .db-from { color: var(--db-muted); min-width: 0; }
        .db-start { margin-right: 8px; }
        .db-more { color: var(--db-text); font-weight: 700; white-space: nowrap; }
        .db-head:hover .db-more { color: var(--db-red); }
        .expand-cell { font-size: 0.85em; }

        .db-platform { white-space: nowrap; color: var(--db-muted); }

        /* Detail expansion */
        .detail-wrap {
          display: grid;
          grid-template-rows: 0fr;
          transition: grid-template-rows 0.25s ease;
        }
        .detail-wrap.wrap-open { grid-template-rows: 1fr; }
        .detail-inner { overflow: hidden; }

        /* Timeline */
        .db-timeline { padding: 4px 0 14px 0; font-size: 0.92em; }
        .db-row {
          display: grid;
          grid-template-columns: 3.3em 22px minmax(0, 1fr) auto;
          column-gap: 8px;
        }
        .db-time { display: flex; flex-direction: column; align-items: flex-end; }
        .db-station { font-weight: 700; }
        .db-plat { text-align: right; }

        .db-rail { position: relative; }
        .db-rail::before {
          content: "";
          position: absolute;
          left: 50%;
          top: 0;
          bottom: 0;
          width: 4px;
          margin-left: -2px;
          background: var(--db-text);
        }
        .db-stop .db-rail::after {
          content: "";
          position: absolute;
          left: 50%;
          top: 0.675em;
          width: 8px;
          height: 8px;
          margin: -7px 0 0 -7px;
          border: 3px solid var(--db-text);
          border-radius: 50%;
          background: var(--db-card);
        }
        .db-stop-dep .db-rail::before { top: 0.675em; }
        .db-stop-arr .db-rail::before { bottom: auto; height: 0.675em; }

        .db-leg { min-height: 2.6em; }
        .db-leginfo { align-self: center; padding: 8px 0; }
        .db-legdur { align-self: flex-end; margin: auto 0; color: var(--db-muted); font-size: 0.85em; }
        .db-chip {
          display: inline-block;
          background: var(--db-fill);
          border-radius: 4px;
          padding: 1px 8px;
          font-size: 0.88em;
          font-weight: 700;
          margin-right: 6px;
          white-space: nowrap;
        }
        .db-direction { color: var(--db-muted); }
        .db-note {
          margin-top: 4px;
          font-size: 0.88em;
          color: var(--warning-color, #c75f00);
        }

        .db-transfer .db-rail::before {
          width: 0;
          margin-left: -2px;
          background: none;
          border-left: 4px dotted var(--db-muted);
        }
        .db-transfer-text { color: var(--db-muted); font-size: 0.9em; padding: 10px 0; }

        .db-empty { padding: 16px 0; text-align: center; color: var(--db-muted); }

        /* Compact variant: one line per connection */
        .db-compact { container-type: inline-size; padding: 4px 16px; }
        .dbc-head {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 0.5em 0;
        }
        .dbc-start {
          flex: 0 1 22%;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .dbc-times { display: flex; align-items: flex-end; gap: 4px; flex: 0 0 auto; }
        .dbc-times .db-tcol { align-items: center; }
        .dbc-planned {
          color: var(--db-muted);
          text-decoration: line-through;
          font-size: 0.85em;
          line-height: 1.3;
          font-variant-numeric: tabular-nums;
        }
        .dbc-times .db-t { line-height: 1.3; }
        .dbc-head .db-bar { flex: 1 1 0; min-width: 0; margin-top: 0; }
        .dbc-head .db-bar-leg {
          min-width: 0;
          padding: 2px 6px;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .dbc-dur { flex: 0 0 auto; color: var(--db-muted); font-size: 0.9em; white-space: nowrap; }
        .dbc-warn { flex: 0 0 auto; color: var(--warning-color, #c75f00); }
        .dbc-warn.db-notice-error { color: var(--db-red); }
        .dbc-head .expand-cell { flex: 0 0 auto; color: var(--db-muted); }
        .dbc-meta { color: var(--db-muted); font-size: 0.95em; margin: 0 0 10px 0; }
        @container (max-width: 400px) {
          .dbc-dur { display: none; }
        }
        @container (max-width: 330px) {
          .dbc-start { display: none; }
        }
      </style>

      <ha-card${title ? ` header="${esc(title)}"` : ""} style="position:relative">
        ${this._updatedHtml(title)}${this._pausedHtml()}
        <div class="db${compact ? " db-compact" : ""}">
          ${emptyHtml}
          ${rowsHtml}
        </div>
      </ha-card>
      ${this._dialogHtml()}
    `;
    this._bindDialog();
  }

  _emptyText() {
    if (this._config.mode === "results") {
      const st = this._hass.states[this._resultsEntity()];
      if (!st) return "Kein Fahrtplaner gefunden (DB Info Plus › Fahrtplaner hinzufügen).";
      if (st.attributes.searching) return "Suche läuft …";
      return st.attributes.error ? `⚠️ ${esc(st.attributes.error)}` : "Noch keine Suche.";
    }
    if (this._config.mode === "saved") return "Keine gemerkten Fahrten für diese Karte. Suche eine Fahrt und tippe auf 🔔.";
    return this._prefixFound
      ? "Aktuell keine Verbindungen verfügbar."
      : `Keine Sensoren gefunden für Prefix: <code>${esc(this._config.entity_prefix)}</code>`;
  }

  _render() {
    if (!this._hass || !this._config) return;

    const sensors = this._getSensors();
    if (this._config.mode) return this._renderDbSkin(sensors, this._config.skin === "db-compact");
    if (this._config.skin === "db") return this._renderDbSkin(sensors);
    if (this._config.skin === "db-compact") return this._renderDbSkin(sensors, true);

    const title = this._config.title || "";
    const showStart = this._config.show_start;
    const threshold = this._config.delay_threshold;

    const rowsHtml = sensors.map((sensor, idx) => {
      const attr = sensor.attributes;
      const key = this._connectionKey(attr);
      const isExpanded = this._expandedKey === key;
      const isOdd = idx % 2 !== 0;

      const details = this._parseDetails(attr.Details || []);
      const problem = this._problem(attr.Problems);
      const canceled = problem && problem.code === "CANCELED";

      const depDelay = this._delayMinutes(attr["Departure Time"], attr["Departure Time Real"]);

      const segmentsHtml = details.map(seg => this._renderSegment(seg)).join("");

      const summaryHtml = `
        <tr class="detail-summary-row">
          <td colspan="4">
            <span class="summary-pill">⏱ ${esc(attr.Duration || "–")}</span>
            <span class="summary-pill">🔁 ${esc(attr.Transfers !== undefined ? attr.Transfers : "–")} ${Number(attr.Transfers) === 1 ? "Umstieg" : "Umstiege"}</span>
            ${depDelay > 0 ? `<span class="summary-pill ${this._delayClass(depDelay)}">+${depDelay} Min Verspätung</span>` : ""}
            ${problem ? `<span class="summary-pill problem-pill">⚠️ ${esc(problem.text)}</span>` : ""}
          </td>
        </tr>`;

      const bgStyle = isOdd ? "background-color:var(--dbi-row-alt);" : "";

      return `
        <tr class="main-row${canceled ? " canceled" : ""}" data-key="${esc(key)}" style="${bgStyle}cursor:pointer;">
          ${showStart ? `<td class="left">${esc(this._formatStart(attr.Departure))}</td>` : ""}
          <td class="left">
            <span class="conn-name">${esc(attr.Name || "–")}</span>
            ${problem && this._config.show_problems ? `<span class="problem-tag">${esc(problem.text)}</span>` : ""}
          </td>
          <td class="center time-cell">${this._renderTimeCell(attr["Departure Time"], attr["Departure Time Real"], threshold)}</td>
          <td class="center time-cell">${this._renderTimeCell(attr["Arrival Time"], attr["Arrival Time Real"], threshold)}</td>
          <td class="center expand-cell">${isExpanded ? "▴" : "▾"}</td>
        </tr>
        <tr class="detail-row" style="${bgStyle}">
          <td colspan="5" class="detail-td">
            <div class="detail-wrap${isExpanded ? " wrap-open" : ""}">
              <div class="detail-inner">
                <table class="detail-table">
                  <tbody>
                    ${summaryHtml}
                    <tr class="detail-divider"><td colspan="4"></td></tr>
                    ${segmentsHtml}
                  </tbody>
                </table>
              </div>
            </div>
          </td>
        </tr>`;
    }).join("");

    const emptyText = this._emptyText();
    const emptyHtml = sensors.length === 0
      ? `<tr><td colspan="5" style="padding:16px;text-align:center;color:var(--secondary-text-color)">
           ${emptyText}
         </td></tr>`
      : "";

    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }

        /* padding on a border-collapse table has no effect -> wrapper */
        .card-wrap {
          overflow: auto;
          padding: 8px;
          /* Rows sit on the card background; the zebra stripe is a translucent
             overlay, so it works on any light or dark theme */
          --dbi-row-alt: var(--db-info-row-alternative-color, rgba(127, 127, 127, 0.1));
          --dbi-ontime: var(--db-info-ontime-color, #2e7d32);
          --dbi-late: var(--db-info-late-color, #d32f2f);
          --dbi-warn: var(--warning-color, #c75f00);
        }
        /* brighter status colours for readable contrast on dark cards */
        .card-wrap.dark {
          --dbi-ontime: var(--db-info-ontime-color, #66bb6a);
          --dbi-late: var(--db-info-late-color, #ff6b61);
          --dbi-warn: var(--warning-color, #ffa726);
        }

        .t-none { color: var(--secondary-text-color); }
        .t-planned, .t-real { display: block; line-height: 1.3; }
        .t-planned {
          color: var(--secondary-text-color);
          text-decoration: line-through;
          font-size: 0.85em;
        }
        .t-ontime { color: var(--dbi-ontime); }
        .t-late { color: var(--dbi-late); }

        table.main-table {
          width: 100%;
          border-collapse: collapse;
        }

        .main-row.canceled .conn-name {
          text-decoration: line-through;
          color: var(--dbi-late);
        }
        .problem-tag {
          display: block;
          font-size: 0.75em;
          color: var(--dbi-warn);
        }
        .main-row.canceled .problem-tag { color: var(--dbi-late); }
        /* no green "on time" for a cancelled connection */
        .main-row.canceled .time-cell span {
          color: var(--secondary-text-color) !important;
          text-decoration: line-through;
        }

        thead th {
          height: 1em;
          padding-left: 0.5em;
          padding-right: 0.5em;
          text-align: left;
          color: var(--primary-text-color);
        }
        thead th.center { text-align: center; }

        tr td {
          padding: 0.5em;
          position: relative;
          overflow: hidden;
          color: var(--primary-text-color);
        }

        td.left   { text-align: left; }
        td.center { text-align: center; }

        .main-row:hover td { background: rgba(127, 127, 127, 0.08); }

        .expand-cell {
          color: var(--secondary-text-color);
          font-size: 0.85em;
          width: 1.5em;
        }

        /* Detail expansion */
        .detail-td { padding: 0 !important; }

        .detail-wrap {
          display: grid;
          grid-template-rows: 0fr;
          transition: grid-template-rows 0.25s ease;
        }
        .detail-wrap.wrap-open {
          grid-template-rows: 1fr;
        }
        .detail-inner {
          overflow: hidden;
        }

        .detail-table {
          width: 100%;
          padding: 0 8px 8px 8px;
          border-collapse: collapse;
          border-top: 1px solid var(--divider-color, rgba(0,0,0,0.12));
        }

        /* Summary */
        .detail-summary-row td { padding: 8px 0.5em 6px 0.5em; }

        .summary-pill {
          display: inline-block;
          background: rgba(127, 127, 127, 0.16);
          border-radius: 12px;
          padding: 2px 10px;
          font-size: 0.82em;
          margin-right: 5px;
          color: var(--primary-text-color);
        }
        .problem-pill { color: var(--dbi-warn); }

        .detail-divider td {
          border-top: 1px solid var(--divider-color, rgba(0,0,0,0.08));
          padding: 0 !important;
        }

        /* Segments */
        .segment-note-row td.segment-note {
          color: var(--dbi-warn);
          font-size: 0.8em;
          padding-top: 0;
        }
        .segment-header-row td,
        .segment-stop-row td,
        .segment-note-row td,
        .segment-walk-row td {
          padding: 2px 0.5em;
          color: var(--primary-text-color);
          font-size: 0.9em;
        }
        .segment-name-cell { padding-top: 8px !important; }
        .segment-direction { color: var(--secondary-text-color); font-size: 0.9em; }

        .segment-walk-cell {
          color: var(--secondary-text-color);
          font-size: 0.85em !important;
          font-style: italic;
          padding: 4px 0.5em !important;
        }

        .stop-label {
          width: 2em;
          color: var(--secondary-text-color);
          font-size: 0.78em;
          font-weight: bold;
          text-transform: uppercase;
        }
        .stop-name  { color: var(--secondary-text-color); }
        .stop-time  { text-align: right; }
        .stop-platform { width: 4em; text-align: right; }

        .platform {
          background: rgba(127, 127, 127, 0.16);
          border-radius: 4px;
          padding: 1px 5px;
          font-size: 0.8em;
          white-space: nowrap;
        }

        .delay-badge {
          font-size: 0.75em;
          border-radius: 10px;
          padding: 1px 7px;
        }
        .delay-late   { background: rgba(244,67,54,0.14); color: var(--dbi-late); }
        .delay-slight { background: rgba(76,175,80,0.14); color: var(--dbi-ontime); }
      </style>

      <ha-card${title ? ` header="${esc(title)}"` : ""} style="position:relative">
        ${this._updatedHtml(title)}${this._pausedHtml()}
        <div class="card-wrap${this._dark ? " dark" : ""}">
          <table class="main-table">
            <thead>
              <tr>
                ${showStart ? '<th class="left">Start</th>' : ""}
                <th class="left">Verbindung</th>
                <th class="center" style="width:4.5em">Abfahrt</th>
                <th class="center" style="width:4.5em">Ankunft</th>
                <th style="width:1.5em"></th>
              </tr>
            </thead>
            <tbody>
              ${emptyHtml}
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      </ha-card>
    `;
  }


  // =====================================================================
  // DB Info Plus additions
  // =====================================================================
  _plusMeta(attr) {
    if (this._config.mode !== "saved") return "";
    const label = this._dayLabel(attr.date);
    return label ? `<span class="db-sep">|</span>${esc(label)}` : "";
  }

  _dayLabel(date) {
    if (!date) return "";
    const d = new Date(date + "T12:00:00");
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const diff = Math.round((d - today) / 86400000);
    if (diff === 0) return "Heute";
    if (diff === 1) return "Morgen";
    return `${["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"][d.getDay()]} ${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.`;
  }

  _plusActions(attr, sensor) {
    const mode = this._config.mode;
    if (!mode && sensor && sensor.entity_id && attr.pinned !== undefined) {
      // route card: pin this connection like a search result
      const on = !!attr.pinned;
      return `<div class="dbp-actions"><button class="dbp-btn${on ? " dbp-on" : ""}" data-action="${on ? "unpin-day" : "pin-ask"}" data-entity="${esc(sensor.entity_id)}" title="${on ? "Nicht mehr merken (dieser Wochentag)" : "Merken + Erinnerungen (jede Woche)"}"><ha-icon icon="${on ? "mdi:bell-ring" : "mdi:bell-outline"}"></ha-icon></button></div>`;
    }
    if (mode === "results") {
      const on = !!attr.pinned;
      return `<div class="dbp-actions"><button class="dbp-btn${on ? " dbp-on" : ""}" data-action="${on ? "unpin-day" : "pin-ask"}" data-index="${esc(attr.index)}" title="${on ? "Nicht mehr merken (dieser Wochentag)" : "Merken + Erinnerungen (jede Woche)"}"><ha-icon icon="${on ? "mdi:bell-ring" : "mdi:bell-outline"}"></ha-icon></button></div>`;
    }
    if (mode === "saved") {
      const on = attr.alerts !== false;
      const confirm = this._confirm === attr.trip_id;
      return `<div class="dbp-actions">
        <span class="dbp-days">#${esc(attr.trip_no)} · ${esc(attr.days_text || "")}</span>
        <button class="dbp-btn${on ? " dbp-on" : ""}" data-action="edit" data-trip="${esc(attr.trip_id)}" title="Erinnerung bearbeiten"><ha-icon icon="${on ? "mdi:bell-ring" : "mdi:bell-off-outline"}"></ha-icon></button>
        <button class="dbp-btn dbp-del${confirm ? " dbp-confirm" : ""}" data-action="delete" data-trip="${esc(attr.trip_id)}" title="Löschen">${confirm ? "Löschen?" : `<ha-icon icon="mdi:delete-outline"></ha-icon>`}</button>
      </div>`;
    }
    return "";
  }

  _plusStatus(attr) {
    if (this._config.mode !== "saved") return "";
    const texts = {
      ok: ["🟢 Pünktlich (live)", "ok"],
      delayed: ["🟠 Verspätet (live)", "warn"],
      underway: ["🚌 Unterwegs", "ok"],
      due: ["⏳ Abfahrt fällig – noch keine Live-Bestätigung", "warn"],
      done: ["🏁 Angekommen", "ok"],
      missing: ["❓ Nicht mehr im Fahrplan", "err"],
      connection: ["⚠️ Anschluss gefährdet", "err"],
      cancelled: ["❌ Fällt aus", "err"],
    };
    const t = texts[attr.status];
    const near = this._plusApproach(attr);
    if (!t) return near;
    const problem = this._problem(attr.Problems);
    if (problem && (attr.status === "cancelled" || attr.status === "connection")) return near;
    let text = esc(t[0]);
    const pos = attr.position;
    if (attr.status === "underway" && pos && pos.stop) {
      const line = pos.line ? `${esc(pos.line)}: ` : "";
      text = pos.at_end
        ? `🚏 ${line}an ${esc(pos.stop)}`
        : `🚌 Unterwegs · ${line}${esc(pos.stop)}${pos.next ? ` <span class="dbp-next">→ ${esc(pos.next)}${pos.next_time ? " " + esc(this._formatTime(pos.next_time) || "") : ""}</span>` : ""}`;
    }
    return `<div class="dbp-status dbp-${t[1]}">${text}</div>${near}`;
  }

  // where the first vehicle is while you wait for it
  _plusApproach(attr) {
    const a = attr.approach;
    if (this._config.mode !== "saved" || !a || !a.stop || attr.status === "underway") return "";
    const line = a.line ? `${esc(a.line)}: ` : "";
    const n = Number(a.stops_away) || 0;
    const halts = `noch ${n} ${n === 1 ? "Halt" : "Halte"}`;
    let text;
    if (a.at_your_stop) text = `🚏 ${line}ist an deiner Haltestelle`;
    else if (a.not_started) text = `🚏 ${line}noch nicht losgefahren · Start ${esc(this._formatTime(a.time) || "")} ${esc(a.stop)} · ${halts}`;
    else text = `🚌 ${line}${esc(a.stop)} · ${halts}${a.next ? ` <span class="dbp-next">→ ${esc(a.next)}${a.next_time ? " " + esc(this._formatTime(a.next_time) || "") : ""}</span>` : ""}`;
    return `<div class="dbp-status dbp-near">${text}</div>`;
  }

  // "Stand HH:MM": time of the last data update, top right of the card
  _updatedTime() {
    const hass = this._hass;
    const mode = this._config.mode;
    let iso = null;
    if (mode === "results") {
      const st = hass.states[this._resultsEntity()];
      iso = st && st.attributes.query && st.attributes.query.searched;
    } else if (mode === "saved") {
      for (const st of this._savedStates(hass)) {
        const c = st.attributes.checked;
        if (c && (!iso || this._parseDate(c) > this._parseDate(iso))) iso = c;
      }
    } else {
      const prefix = this._config.entity_prefix;
      const st = Object.keys(hass.states).filter(id => id.startsWith(prefix)).map(id => hass.states[id])
        .find(x => x.attributes && x.attributes.last_update);
      iso = st && st.attributes.last_update;
    }
    return iso ? this._parseDate(iso) : null;
  }

  _updatedHtml(title) {
    if (!this._hass || this._config.show_updated === false) return "";
    const d = this._updatedTime();
    if (!d || isNaN(d)) return "";
    const today = new Date();
    const time = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    const day = d.toDateString() === today.toDateString() ? "" : `${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} `;
    const pos = title ? "position:absolute;top:6px;right:12px;" : "text-align:right;padding:6px 12px 0;";
    return `<div class="dbp-updated" title="Letzte Aktualisierung der Daten" style="${pos}font-size:.72em;line-height:1.2;color:var(--secondary-text-color);opacity:.85;z-index:1">Stand ${day}${time}</div>`;
  }

  _plusLeave(attr) {
    if (this._config.mode !== "saved" || !attr.leave_time) return "";
    const t = this._formatTime(attr.leave_time);
    return t ? `<span class="dbp-leave"> · Losgehen ${t} (${esc(attr.lead)} min vorher)</span>` : "";
  }

  _plusHeader() {
    if (this._config.mode !== "results") return "";
    const st = this._hass.states[this._resultsEntity()];
    if (!st) return "";
    const q = st.attributes.query || {};
    if (!q.from && !q.to) return "";
    const when = q.time ? new Date(String(q.time).replace(/([+-]\d{2})(\d{2})$/, "$1:$2")) : null;
    const whenText = when && !isNaN(when) ? `${when.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" })} ${when.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}` : "";
    const busy = st.attributes.searching ? `<span class="dbp-busy">Suche läuft …</span>` : "";
    const err = st.attributes.error && (st.attributes.connections || []).length ? `<div class="dbp-status dbp-err">⚠️ ${esc(st.attributes.error)}</div>` : "";
    return `<div class="dbp-query"><div class="dbp-route">${esc(q.from || "–")} → ${esc(q.to || "–")}</div>
      <div class="dbp-when">${q.arrival ? "Ankunft bis" : "Abfahrt ab"} ${esc(whenText)} ${busy}</div>${err}</div>`;
  }

  _plusGroups(sensors, rows) {
    if (this._config.mode !== "saved" || this._config.show_groups === false) return rows.join("");
    const name = s => {
      const a = s.attributes;
      const filtered = this._config.category || Array.isArray(this._config.entities);
      return filtered ? (a.group || "") : [a.category, a.group].filter(Boolean).join(" · ");
    };
    const names = [...new Set(sensors.map(name))].sort((a, b) => (a === "") - (b === "") || a.localeCompare(b));
    if (names.length === 1 && names[0] === "") return rows.join("");
    return names.map(n => `<div class="dbp-group">${esc(n || "Ohne Gruppe")}</div>` +
      sensors.map((s, i) => (name(s) === n ? rows[i] : "")).join("")).join("");
  }

  _knownValues(key, category) {
    const vals = this._allTrips(this._hass)
      .filter(s => category === undefined || String(s.attributes.category || "").toLowerCase() === String(category || "").toLowerCase())
      .map(s => s.attributes[key]).filter(Boolean);
    const base = key === "category" ? ["Hinweg", "Rückweg"] : [];
    return [...new Set(base.concat(vals))];
  }

  _action(el) {
    const a = el.getAttribute("data-action");
    const call = (service, data) => this._hass.callService("db_info_plus", service, data)
      .catch(err => { this._toast = String(err && err.message || err); console.warn("db-info-plus-card", err); });
    const ent = el.getAttribute("data-entity");
    if (a === "unpin-day") return call("pin", ent ? { entity_id: ent } : { index: parseInt(el.getAttribute("data-index"), 10) });
    if (a === "pin-ask") {
      const st = this._hass.states[this._resultsEntity()];
      const idx = parseInt(el.getAttribute("data-index"), 10);
      const conn = ent
        ? (this._hass.states[ent] || {}).attributes
        : ((st && st.attributes.connections) || []).find(c => c.index === idx);
      if (!conn) return;
      const lead = (st && st.attributes.default_lead) ?? 5;
      this._dialog = {
        mode: "pin", index: idx, entity: ent, title: "Fahrt merken",
        sub: `${conn.Name || ""} · ${this._formatTime(conn["Departure Time"]) || ""} · jeden ${["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"][(this._parseDate(conn["Departure Time"]) || new Date()).getDay()]}`,
        category: this._config.default_category ?? this._last?.category ?? "",
        group: this._config.default_group ?? this._last?.group ?? "",
        lead, alerts: true,
      };
      return this._render();
    }
    if (a === "edit") {
      const s = this._allTrips(this._hass).find(x => x.attributes.trip_id === el.getAttribute("data-trip"));
      if (!s) return;
      const t = s.attributes;
      this._dialog = {
        mode: "edit", trip: t.trip_id, title: `Fahrt #${t.trip_no} bearbeiten`,
        sub: `${t.Name || t.trip_name} · ${t.time} · ${t.days_text}`,
        category: t.category || "", group: t.group || "", lead: t.lead ?? 0, alerts: t.alerts !== false,
      };
      return this._render();
    }
    if (a === "delete") {
      const id = el.getAttribute("data-trip");
      if (this._confirm === id) { this._confirm = null; call("unpin", { trip: id }); }
      else {
        this._confirm = id;
        clearTimeout(this._confirmTimer);
        this._confirmTimer = setTimeout(() => { this._confirm = null; this._render(); }, 4000);
      }
      return this._render();
    }
    if (a === "dlg-cancel") return this._closeDialog();
    if (a === "dlg-ok") {
      const d = this._readDialog();
      const data = { category: d.category.trim(), group: d.group.trim(), lead: Math.max(0, parseInt(d.lead, 10) || 0), alerts: !!d.alerts };
      if (d.mode === "pin") { this._last = { category: data.category, group: data.group }; call("pin", d.entity ? { entity_id: d.entity, ...data } : { index: d.index, ...data }); }
      else call("update_trip", { trip: d.trip, ...data });
      return this._closeDialog();
    }
  }

  _readDialog() {
    const r = this.shadowRoot, d = this._dialog;
    if (!d) return {};
    const v = id => r.getElementById(id);
    if (v("dbp-cat")) {
      d.category = v("dbp-cat").value; d.group = v("dbp-grp").value;
      d.lead = v("dbp-lead").value; d.alerts = v("dbp-al").checked;
    }
    return d;
  }

  _closeDialog() {
    this._dialog = null;
    this._pendingRender = false;
    this._lastStates = null;
    if (this._hass) this.hass = this._hass;
  }

  _dialogHtml() {
    const d = this._dialog;
    if (!d) return "";
    const opts = list => list.map(c => `<option value="${esc(c)}"></option>`).join("");
    return `
      <div class="dbp-overlay" data-action="dlg-cancel">
        <div class="dbp-dialog" role="dialog">
          <div class="dbp-dt">${esc(d.title)}</div>
          <div class="dbp-ds">${esc(d.sub)}</div>
          <label>Karte (Kategorie)<input id="dbp-cat" list="dbp-cats" value="${esc(d.category)}" placeholder="z.B. Hinweg"></label>
          <datalist id="dbp-cats">${opts(this._knownValues("category"))}</datalist>
          <label>Gruppe in der Karte<input id="dbp-grp" list="dbp-grps" value="${esc(d.group)}" placeholder="z.B. Mo & Mi"></label>
          <datalist id="dbp-grps">${opts(this._knownValues("group", d.category))}</datalist>
          <label>Erinnerung: losgehen … Minuten vor der ersten Abfahrt<input id="dbp-lead" type="number" min="0" max="90" step="1" value="${esc(d.lead)}"></label>
          <label class="dbp-chk"><input id="dbp-al" type="checkbox" ${d.alerts ? "checked" : ""}><span>Erinnerungen für diese Fahrt (Losgehen, Verspätung, Ausfall)</span></label>
          <div class="dbp-da">
            <button class="dbp-txt" data-action="dlg-cancel">Abbrechen</button>
            <button class="dbp-pri" data-action="dlg-ok">${d.mode === "pin" ? "Merken" : "Speichern"}</button>
          </div>
        </div>
      </div>`;
  }

  _bindDialog() {
    if (!this._dialog) return;
    const r = this.shadowRoot;
    const cat = r.getElementById("dbp-cat");
    if (!cat) return;
    // clicks inside the dialog must not close it (overlay has data-action="dlg-cancel")
    r.querySelector(".dbp-dialog").addEventListener("click", e => {
      const act = e.target.closest("[data-action]");
      if (!act || act.classList.contains("dbp-overlay")) e.stopPropagation();
    });
    cat.addEventListener("change", () => {
      this._readDialog();
      r.getElementById("dbp-grps").innerHTML = this._knownValues("group", cat.value).map(c => `<option value="${esc(c)}"></option>`).join("");
    });
  }

  // 1 unit = ~50px: header + table head + one row per connection
  getCardSize() {
    const rows = parseInt(this._config?.max_connections) || 5;
    // the db skin has no table head, but each connection is about twice as tall
    if (this._config?.skin === "db") return (this._config?.title ? 1 : 0) + rows * 2;
    if (this._config?.skin === "db-compact") return (this._config?.title ? 1 : 0) + rows;
    return (this._config?.title ? 1 : 0) + 1 + rows;
  }

  // Sections dashboard: full width by default, height grows with the details
  getGridOptions() {
    return { columns: 12, min_columns: 6, rows: "auto" };
  }

  static getConfigElement() {
    return document.createElement("db-info-plus-card-editor");
  }

  static getStubConfig() {
    return { entity_prefix: "", title: "", show_start: true, show_problems: false, delay_threshold: 5, max_connections: 5, hide_city: "" };
  }
}

customElements.define("db-info-plus-card", DbInfoPlusCard);


// The editor is built from Home Assistant's own form elements (ha-form with
// selectors), so it looks and behaves like the editors of the built-in cards
const EDITOR_LABELS = {
  verbindung: "Verbindung",
  entity_prefix: "Verbindung",
  title: "Titel (optional)",
  skin: "Design",
  delay_threshold: "Verspätung in Rot ab",
  max_connections: "Anzahl Verbindungen",
  hide_city: "Ortsnamen ausblenden (optional)",
  show_start: "Start anzeigen",
  show_problems: "Warnungen unter der Verbindung anzeigen",
};

const EDITOR_HELPERS = {
  verbindung: "Route, Suchergebnisse, eine Karte (alle Fahrten darin) oder einzelne gemerkte Fahrten – mehrere möglich",
  entity_prefix: "Es werden nur Sensoren der DB Info Integration angeboten",
  hide_city: "Entfernt diese Ortsnamen aus dem Start, mehrere mit Komma trennen (z.B. Stuttgart, S-Feuerbach)",
  show_problems: "z.B. „Anschluss gefährdet“. In den Details stehen sie immer",
};

class DbInfoPlusCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = {};
  }

  setConfig(config) {
    this._config = { ...config };
    this._update();
  }

  set hass(hass) {
    this._hass = hass;
    this._update();
  }

  connectedCallback() {
    this._ensureForm();
  }

  // ha-form is loaded lazily by Home Assistant. Asking a built-in card for its
  // editor pulls it in if no other editor has been opened yet
  async _ensureForm() {
    if (this._form || this._loading) return;
    this._loading = true;
    try {
      if (!customElements.get("ha-form") && window.loadCardHelpers) {
        const helpers = await window.loadCardHelpers();
        const card = await helpers.createCardElement({ type: "entities", entities: [] });
        if (card && card.constructor.getConfigElement) await card.constructor.getConfigElement();
      }
    } catch (e) {
      // fall through: the form upgrades as soon as ha-form gets defined
    }
    const form = document.createElement("ha-form");
    form.computeLabel = (schema) => EDITOR_LABELS[schema.name] || schema.name;
    form.computeHelper = (schema) => EDITOR_HELPERS[schema.name];
    form.addEventListener("value-changed", (e) => this._valueChanged(e));
    this.shadowRoot.appendChild(form);
    this._form = form;
    this._update();
  }

  _getConnectionGroups() {
    if (!this._hass) return [];
    const groups = {};
    for (const [entityId, state] of Object.entries(this._hass.states)) {
      const match = entityId.match(/^(sensor\.(.+))_(verbindung|connection)_\d+$/i);
      if (!match) continue;
      const prefix = match[1] + "_" + match[3] + "_";
      if (groups[prefix]) continue;
      const friendlyName = state.attributes.friendly_name || entityId;
      const label = friendlyName.replace(/\s*(verbindung|connection)\s*\d+\s*$/i, "").trim();
      groups[prefix] = label;
    }
    return Object.entries(groups).sort((a, b) => a[1].localeCompare(b[1]));
  }

  _cardType() {
    return String(this._config.type || "").replace(/^custom:/, "");
  }

  _plusOptions(withRoutes) {
    const out = [];
    if (withRoutes) {
      for (const [value, label] of this._getConnectionGroups()) out.push({ value: "route:" + value, label: `🚆 Route: ${label}` });
      out.push({ value: "results", label: "🔎 Suchergebnisse (Fahrtplaner)" });
    }
    const trips = Object.values(this._hass.states).filter(s => s.attributes && s.attributes.db_info_plus_trip)
      .sort((a, b) => (a.attributes.trip_no || 0) - (b.attributes.trip_no || 0));
    const cats = [...new Set(trips.map(s => s.attributes.category).filter(Boolean))].sort();
    for (const cat of cats) out.push({ value: "cat:" + cat, label: `📁 Karte „${cat}“ (alle Fahrten darin)` });
    for (const s of trips) {
      const a = s.attributes;
      out.push({ value: s.entity_id, label: `🔔 #${a.trip_no} · ${a.trip_name}${a.days_text ? " · " + a.days_text : ""}${a.category ? " · " + a.category : ""}${a.group ? " / " + a.group : ""}` });
    }
    return out;
  }

  _verbindungValue() {
    const c = this._config;
    const t = this._cardType();
    if (t === "db-info-plus-card" && c.entity_prefix && !c.mode) return ["route:" + c.entity_prefix];
    if (c.mode === "results") return ["results"];
    const cats = c.category === undefined || c.category === null || c.category === "" ? [] : (Array.isArray(c.category) ? c.category : String(c.category).split(","));
    const ents = Array.isArray(c.entities) ? c.entities.map(e => (typeof e === "string" ? e : e.entity)) : [];
    return cats.map(x => "cat:" + String(x).trim()).concat(ents);
  }

  _schema() {
    const t = this._cardType();
    if (t === "db-info-plus-results-card" || t === "db-info-plus-saved-card" || this._config.mode) {
      const rest = this._schemaRest();
      if (t === "db-info-plus-results-card" || this._config.mode === "results") {
        if (t === "db-info-plus-card") rest.unshift({ name: "verbindung", selector: { select: { mode: "dropdown", multiple: true, options: this._plusOptions(true) } } });
        return rest;
      }
      return [{ name: "verbindung", selector: { select: { mode: "dropdown", multiple: true, options: this._plusOptions(t === "db-info-plus-card") } } }].concat(rest);
    }
    if (t === "db-info-plus-card") {
      return [{ name: "verbindung", selector: { select: { mode: "dropdown", multiple: true, options: this._plusOptions(true) } } }].concat(this._schemaRest());
    }
    return this._schemaOriginal();
  }

  _schemaRest() {
    return this._schemaOriginal().filter(x => x.name !== "entity_prefix").map(x => {
      if (x.type === "grid") {
        return { ...x, schema: x.schema.map(y => (y.name === "max_connections" ? { ...y, selector: { number: { min: 1, max: 50, step: 1, mode: "box" } } } : y)) };
      }
      return x;
    });
  }

  _schemaOriginal() {
    const connections = this._getConnectionGroups().map(([value, label]) => ({ value, label }));
    // keep a prefix that was typed in YAML and matches no sensor (yet) selectable
    const current = this._config.entity_prefix;
    if (current && !connections.some(o => o.value === current)) {
      connections.push({ value: current, label: current });
    }
    return [
      { name: "entity_prefix", required: true, selector: { select: { mode: "dropdown", options: connections } } },
      { name: "title", selector: { text: {} } },
      {
        name: "skin",
        selector: {
          select: {
            mode: "dropdown",
            options: [
              { value: "default", label: "Standard (Tabelle)" },
              { value: "db", label: "Deutsche Bahn (wie bahn.de)" },
              { value: "db-compact", label: "Deutsche Bahn kompakt (eine Zeile pro Verbindung)" },
            ],
          },
        },
      },
      {
        type: "grid",
        name: "",
        schema: [
          { name: "max_connections", selector: { number: { min: 1, max: 5, step: 1, mode: "box" } } },
          { name: "delay_threshold", selector: { number: { min: 1, max: 60, step: 1, mode: "box", unit_of_measurement: "min" } } },
        ],
      },
      { name: "hide_city", selector: { text: {} } },
      { name: "show_start", selector: { boolean: {} } },
      { name: "show_problems", selector: { boolean: {} } },
    ];
  }

  // Form values: the config with the card's defaults filled in
  _data() {
    const c = this._config;
    return {
      verbindung: this._verbindungValue(),
      entity_prefix: c.entity_prefix || "",
      title: c.title || "",
      skin: SKINS.includes(c.skin) ? c.skin : (c.mode || this._cardType() !== "db-info-card" && this._cardType() !== "db-info-plus-card" ? "db" : "default"),
      max_connections: c.max_connections ?? (c.mode || this._cardType().startsWith("db-info-plus-") ? 10 : 5),
      delay_threshold: c.delay_threshold ?? 5,
      hide_city: Array.isArray(c.hide_city) ? c.hide_city.join(", ") : (c.hide_city || ""),
      show_start: c.show_start !== false,
      show_problems: c.show_problems === true,
    };
  }

  _update() {
    const form = this._form;
    if (!form || !this._hass) return;
    form.hass = this._hass;
    form.data = this._data();
    // a new schema object re-renders the form, so only replace it when it changed
    const schema = this._schema();
    const signature = JSON.stringify(schema);
    if (signature !== this._schemaSignature) {
      this._schemaSignature = signature;
      form.schema = schema;
    }
  }

  _valueChanged(e) {
    e.stopPropagation();
    const value = { ...(e.detail.value || {}) };
    const config = { ...this._config };
    if ("verbindung" in value) {
      const sel = Array.isArray(value.verbindung) ? value.verbindung : [value.verbindung].filter(Boolean);
      const before = JSON.stringify(this._verbindungValue());
      if (JSON.stringify(sel) !== before) {
        const t = this._cardType();
        const route = sel.find(v => v.startsWith("route:"));
        delete config.entity_prefix; delete config.entities; delete config.category;
        if (t === "db-info-plus-card") delete config.mode;
        if (route && t === "db-info-plus-card") config.entity_prefix = route.slice(6);
        else if (sel.includes("results") && t === "db-info-plus-card") config.mode = "results";
        else {
          if (t === "db-info-plus-card" && sel.length) config.mode = "saved";
          const cats = sel.filter(v => v.startsWith("cat:")).map(v => v.slice(4));
          const ents = sel.filter(v => v.startsWith("sensor."));
          if (cats.length) config.category = cats.length === 1 ? cats[0] : cats;
          if (ents.length) config.entities = ents;
        }
      }
      delete value.verbindung;
    }
    delete value.entity_prefix;
    for (const [key, val] of Object.entries(value)) {
      // an emptied field falls back to the card's default
      if (val === undefined || val === null || val === "") delete config[key];
      else config[key] = val;
    }
    const clamp = (key, min, max) => {
      if (config[key] === undefined) return;
      const n = parseInt(config[key]);
      if (isNaN(n)) delete config[key];
      else config[key] = Math.min(max, Math.max(min, n));
    };
    clamp("max_connections", 1, config.mode || this._cardType().startsWith("db-info-plus-") && this._cardType() !== "db-info-plus-card" ? 50 : 5);
    clamp("delay_threshold", 1, 60);
    // an untouched YAML list stays a list instead of becoming a string
    if (Array.isArray(this._config.hide_city) && value.hide_city === this._config.hide_city.join(", ")) {
      config.hide_city = this._config.hide_city;
    }
    this._config = config;
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config }, bubbles: true, composed: true }));
  }
}

customElements.define("db-info-plus-card-editor", DbInfoPlusCardEditor);



// =====================================================================
// DB Info Plus: separate card types for the card picker
// =====================================================================
class DbInfoPlusResultsCard extends DbInfoPlusCard {
  setConfig(config) { super.setConfig({ ...config, mode: "results" }); }
  static getConfigElement() { return document.createElement("db-info-plus-card-editor"); }
  static getStubConfig() { return { title: "Verbindungen" }; }
}
customElements.define("db-info-plus-results-card", DbInfoPlusResultsCard);

class DbInfoPlusSavedCard extends DbInfoPlusCard {
  setConfig(config) { super.setConfig({ ...config, mode: "saved" }); }
  static getConfigElement() { return document.createElement("db-info-plus-card-editor"); }
  static getStubConfig() { return { title: "Gemerkte Fahrten" }; }
}
customElements.define("db-info-plus-saved-card", DbInfoPlusSavedCard);

// ---------------------------------------------------------------------
// Search card
// ---------------------------------------------------------------------
const SEARCH_DEFAULTS = {
  start_entity: "text.fahrtplaner_start",
  destination_entity: "text.fahrtplaner_ziel",
  pick_entity: "select.fahrtplaner_start_wahlen",
  arrival_entity: "switch.fahrtplaner_ankunftszeit_verwenden",
  time_entity: "datetime.fahrtplaner_reisezeit",
  results_entity: "sensor.fahrtplaner_ergebnisse",
};

const SEARCH_TEXT = {
  de: { title: "Fahrt suchen", start: "Start (Haltestelle, Adresse, Zone)", dest: "Ziel", gps: "Aktueller Standort", swap: "Tauschen", dep: "Abfahrt", arr: "Ankunft", now: "Jetzt", search: "Suchen" },
  en: { title: "Find a trip", start: "Start (stop, address, zone)", dest: "Destination", gps: "Current location", swap: "Swap", dep: "Departure", arr: "Arrival", now: "Now", search: "Search" },
};

const pad2 = n => String(n).padStart(2, "0");
const localInput = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

class DbInfoPlusSearchCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._v = null;
  }

  setConfig(config) {
    this._raw = { ...config };
    this._config = { ...SEARCH_DEFAULTS, ...config };
    this._resolved = false;
    this._v = null;
    if (this._hass) this._render();
  }

  _resolve(hass) {
    const keys = { start_entity: "from", destination_entity: "to", pick_entity: "pick_from", arrival_entity: "arrival", time_entity: "time", results_entity: "results" };
    for (const [opt, key] of Object.entries(keys)) {
      if (this._raw && this._raw[opt]) continue;
      this._config[opt] = dbpFindEntity(hass, key, SEARCH_DEFAULTS[opt]);
    }
    this._resolved = true;
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    const c = this._config;
    if (!c) return;
    if (!this._resolved) this._resolve(hass);
    const st = id => hass.states[id];
    const sig = [c.start_entity, c.destination_entity, c.arrival_entity, c.time_entity, c.results_entity, c.pick_entity]
      .map(id => (st(id) ? st(id).last_updated : "-")).join("|");
    if (sig === this._sig && !first) return;
    this._sig = sig;
    // take values from Home Assistant unless the user is editing them right now
    const fromHa = {
      start: st(c.start_entity)?.state ?? "",
      dest: st(c.destination_entity)?.state ?? "",
      arrival: st(c.arrival_entity)?.state === "on",
      time: st(c.time_entity)?.state,
    };
    if (!this._v) this._v = { ...fromHa, timeLocal: this._toLocal(fromHa.time) };
    else {
      if (!this._dirty?.start) this._v.start = fromHa.start;
      if (!this._dirty?.dest) this._v.dest = fromHa.dest;
      if (!this._dirty?.arrival) this._v.arrival = fromHa.arrival;
      if (!this._dirty?.time) this._v.timeLocal = this._toLocal(fromHa.time);
    }
    if (this.shadowRoot.activeElement) { this._refreshStatus(); return; }
    this._render();
  }

  _toLocal(value) {
    const d = value && !["unknown", "unavailable"].includes(value) ? new Date(value) : new Date();
    return localInput(isNaN(d) ? new Date() : d);
  }

  _clean(v) { return ["unknown", "unavailable"].includes(v) ? "" : (v || ""); }

  _places() {
    const pick = this._hass.states[this._config.pick_entity];
    const opts = (pick && pick.attributes.options) || [];
    return opts.filter(o => o !== "—");
  }

  _refreshStatus() {
    const res = this._hass.states[this._config.results_entity];
    const busy = !!(res && res.attributes.searching);
    const btn = this.shadowRoot.getElementById("go");
    if (btn) btn.classList.toggle("busy", busy);
    const msg = this.shadowRoot.getElementById("msg");
    if (msg) msg.textContent = res && res.attributes.error && !busy ? `⚠️ ${res.attributes.error}` : "";
  }

  _render() {
    const v = this._v || { start: "", dest: "", arrival: false, timeLocal: localInput(new Date()) };
    const places = this._places();
    const lang = String(this._hass.locale?.language || this._hass.language || "de").slice(0, 2);
    const t = SEARCH_TEXT[lang] || SEARCH_TEXT.en;
    const title = this._config.title ?? t.title;
    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        .wrap { padding: 12px 16px 16px; display: flex; flex-direction: column; gap: 10px; }
        .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .places { display: flex; gap: 8px; align-items: stretch; }
        .fields { flex: 1; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
        .field { display: flex; align-items: center; gap: 8px; background: var(--secondary-background-color, rgba(128,128,128,.15));
                 border: 1px solid var(--divider-color); border-radius: 10px; padding: 0 6px 0 10px; }
        .field ha-icon { color: var(--secondary-text-color); --mdc-icon-size: 20px; flex: 0 0 auto; }
        input { font: inherit; font-size: 1em; color: var(--primary-text-color); background: transparent; border: none; outline: none;
                padding: 10px 0; flex: 1; min-width: 0; }
        input[type=datetime-local] { color-scheme: light dark; width: 100%; min-width: 0; }
        .ib { border: none; background: none; color: var(--secondary-text-color); cursor: pointer; padding: 6px; border-radius: 50%; display: flex; }
        .ib:hover { background: rgba(127,127,127,.15); }
        .swap { align-self: center; border: 1px solid var(--divider-color); }
        .seg { display: flex; border: 1px solid var(--divider-color); border-radius: 10px; overflow: hidden; flex: 0 0 auto; }
        .seg button { border: none; background: transparent; color: var(--primary-text-color); padding: 9px 12px; font: inherit; cursor: pointer; }
        .seg button.on { background: var(--primary-color); color: var(--text-primary-color, #fff); font-weight: 700; }
        .time { flex: 1 1 190px; min-width: 0; }
        .now { border: 1px solid var(--divider-color); border-radius: 10px; background: none; color: var(--primary-color); font: inherit; font-weight: 700; padding: 9px 12px; cursor: pointer; }
        .go { border: none; border-radius: 10px; background: var(--db-info-red, #ec0016); color: #fff; font: inherit; font-weight: 700;
              font-size: 1.05em; padding: 12px; cursor: pointer; display: flex; justify-content: center; align-items: center; gap: 8px; }
        .go.busy ha-icon { animation: spin 1s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .msg { color: var(--db-info-red, #ec0016); font-size: .9em; min-height: 0; }
      </style>
      <ha-card${title ? ` header="${esc(title)}"` : ""}>
        <div class="wrap">
          <div class="places">
            <div class="fields">
              <div class="field"><ha-icon icon="mdi:map-marker"></ha-icon>
                <input id="start" list="pl" placeholder="${esc(t.start)}" value="${esc(this._clean(v.start))}">
                <button class="ib" data-act="gps-start" title="${esc(t.gps)}"><ha-icon icon="mdi:crosshairs-gps"></ha-icon></button></div>
              <div class="field"><ha-icon icon="mdi:flag-checkered"></ha-icon>
                <input id="dest" list="pl" placeholder="${esc(t.dest)}" value="${esc(this._clean(v.dest))}">
                <button class="ib" data-act="gps-dest" title="${esc(t.gps)}"><ha-icon icon="mdi:crosshairs-gps"></ha-icon></button></div>
            </div>
            <button class="ib swap" data-act="swap" title="${esc(t.swap)}"><ha-icon icon="mdi:swap-vertical"></ha-icon></button>
          </div>
          <datalist id="pl">${places.map(p => `<option value="${esc(p)}"></option>`).join("")}</datalist>
          <div class="row">
            <div class="seg">
              <button data-act="dep" class="${v.arrival ? "" : "on"}">${esc(t.dep)}</button>
              <button data-act="arr" class="${v.arrival ? "on" : ""}">${esc(t.arr)}</button>
            </div>
            <div class="field time"><input id="time" type="datetime-local" value="${esc(v.timeLocal)}">
              <button class="ib" data-act="now" title="${esc(t.now)}"><ha-icon icon="mdi:clock-fast"></ha-icon></button></div>
          </div>
          <button class="go" id="go" data-act="search"><ha-icon icon="mdi:magnify"></ha-icon> ${esc(t.search)}</button>
          <div class="msg" id="msg"></div>
        </div>
      </ha-card>`;
    const r = this.shadowRoot;
    const mark = (key, val) => { this._dirty = { ...(this._dirty || {}), [key]: true }; this._v[key] = val; };
    r.getElementById("start").addEventListener("input", e => mark("start", e.target.value));
    r.getElementById("dest").addEventListener("input", e => mark("dest", e.target.value));
    r.getElementById("time").addEventListener("input", e => mark("timeLocal", e.target.value) || (this._dirty.time = true));
    r.querySelectorAll("[data-act]").forEach(el => el.addEventListener("click", () => this._act(el.dataset.act)));
    r.querySelectorAll("input").forEach(el => el.addEventListener("keydown", e => { if (e.key === "Enter") this._act("search"); }));
    this._refreshStatus();
  }

  _act(a) {
    const v = this._v;
    const gps = "📍 Aktueller Standort";
    if (a === "gps-start") { v.start = gps; this._dirty = { ...(this._dirty || {}), start: true }; }
    if (a === "gps-dest") { v.dest = gps; this._dirty = { ...(this._dirty || {}), dest: true }; }
    if (a === "swap") { [v.start, v.dest] = [v.dest, v.start]; this._dirty = { ...(this._dirty || {}), start: true, dest: true }; }
    if (a === "dep" || a === "arr") { v.arrival = a === "arr"; this._dirty = { ...(this._dirty || {}), arrival: true }; }
    if (a === "now") { v.timeLocal = localInput(new Date()); this._dirty = { ...(this._dirty || {}), time: true }; }
    if (a === "search") {
      const data = { arrival: !!v.arrival, time: v.timeLocal.replace("T", " ") + ":00" };
      if (String(v.start || "").trim()) data.start = v.start.trim();
      if (String(v.dest || "").trim()) data.destination = v.dest.trim();
      this._dirty = {};
      const btn = this.shadowRoot.getElementById("go");
      if (btn) btn.classList.add("busy");
      this._hass.callService("db_info_plus", "search", data).catch(err => {
        const msg = this.shadowRoot.getElementById("msg");
        if (msg) msg.textContent = `⚠️ ${err.message || err}`;
      });
      return;
    }
    this._render();
  }

  getCardSize() { return 4; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }
  static getConfigElement() { return document.createElement("db-info-plus-search-card-editor"); }
  static getStubConfig() { return {}; }
}
customElements.define("db-info-plus-search-card", DbInfoPlusSearchCard);

class DbInfoPlusSearchCardEditor extends DbInfoPlusCardEditor {
  _schema() { return [{ name: "title", selector: { text: {} } }]; }
  _data() { return { title: this._config.title || "" }; }
}
customElements.define("db-info-plus-search-card-editor", DbInfoPlusSearchCardEditor);

window.customCards = window.customCards || [];
window.customCards.push(
  {
    type: "db-info-plus-search-card",
    name: "DB Info Plus – Fahrt suchen",
    description: "Start, Ziel, Abfahrt/Ankunft und Zeit eingeben und Verbindungen suchen",
    preview: false,
  },
  {
    type: "db-info-plus-results-card",
    name: "DB Info Plus – Verbindungen",
    description: "Suchergebnisse des Fahrtplaners mit 🔔 zum Merken",
    preview: false,
  },
  {
    type: "db-info-plus-saved-card",
    name: "DB Info Plus – Gemerkte Fahrten",
    description: "Gemerkte Fahrten mit Live-Status, Erinnerung bearbeiten und Löschen",
    preview: false,
  },
  {
    type: "db-info-plus-card",
    name: "DB Info Plus – Route",
    description: "Verbindungen einer DB Info (Plus) Route oder gemerkte Fahrten",
    preview: false,
  },
);
console.info("%c DB-INFO-PLUS-CARD %c 1.5.0b1 ", "color:#fff;background:#ec0016", "color:#ec0016");


// ---------------------------------------------------------------------
// Settings card
// ---------------------------------------------------------------------
const SETTINGS_TEXT = {
  de: {
    title: "DB Info Plus – Erinnerungen",
    fetch: "Datenabruf",
    fetch_help: "Aus: nichts wird im Hintergrund geladen, keine Erinnerungen. Aktualisieren-Knopf und Suche funktionieren weiter.",
    routes: "Routen automatisch aktualisieren",
    push: "Push-Benachrichtigung",
    push_help: "An welche Geräte die Meldungen gehen",
    voice: "Sprachansage",
    mode_script: "Skript",
    mode_tts: "Text-to-Speech",
    script_help: "Skript bekommt den Text als Variable message",
    tts_entity: "TTS-Dienst",
    tts_targets: "Lautsprecher",
    tts_voice: "Stimme (optional)",
    tts_voice_ph: "z.B. de_DE-thorsten-medium",
    language: "Sprache der Meldungen",
    auto: "Automatisch",
    times: "Zeiten",
    default_lead: "Standard-Vorlauf",
    default_lead_help: "Losgehen … Minuten vor der ersten Abfahrt (neue Fahrten)",
    leave_soon: "„Bald losgehen“-Erinnerung",
    leave_soon_help: "… Minuten vor dem Losgehen",
    delay_threshold: "Verspätungsalarm ab",
    delay_threshold_help: "Minuten Verspätung – auch jede Änderung um so viele Minuten meldet die neue Zeit",
    check_interval: "Prüfintervall",
    check_interval_help: "Minuten zwischen zwei Abfragen (kurz vor Abfahrt jede Minute)",
    window: "Überwachung ab",
    window_help: "Minuten vor der Abfahrt",
    me: "Ich (für „Aktueller Standort“)",
    none: "– keins –",
    test: "Test-Erinnerung senden",
    sent: "Gesendet ✓",
    no_planner: "Kein Fahrtplaner gefunden. Bitte unter Einstellungen › Geräte & Dienste › DB Info Plus › „Fahrtplaner“ hinzufügen.",
    min: "Min",
  },
  en: {
    title: "DB Info Plus – Alerts",
    fetch: "Data fetching",
    fetch_help: "Off: nothing is loaded in the background, no alerts. Refresh button and search keep working.",
    routes: "Update routes automatically",
    push: "Push notification",
    push_help: "Devices that get the messages",
    voice: "Voice announcement",
    mode_script: "Script",
    mode_tts: "Text-to-speech",
    script_help: "The script gets the text as variable message",
    tts_entity: "TTS service",
    tts_targets: "Speakers",
    tts_voice: "Voice (optional)",
    tts_voice_ph: "e.g. en_GB-alba-medium",
    language: "Language of the messages",
    auto: "Automatic",
    times: "Times",
    default_lead: "Default lead time",
    default_lead_help: "Leave … minutes before the first departure (new trips)",
    leave_soon: "“Leave soon” reminder",
    leave_soon_help: "… minutes before leaving",
    delay_threshold: "Delay alert from",
    delay_threshold_help: "minutes of delay – every change by this much also sends the new time",
    check_interval: "Check interval",
    check_interval_help: "minutes between two checks (every minute shortly before departure)",
    window: "Watch from",
    window_help: "minutes before departure",
    me: "Me (for “current location”)",
    none: "– none –",
    test: "Send test alert",
    sent: "Sent ✓",
    no_planner: "No journey planner found. Add it under Settings › Devices & services › DB Info Plus › “Journey planner”.",
    min: "min",
  },
};

const NUMBER_SETTINGS = [
  ["default_lead", 0, 90],
  ["leave_soon", 0, 60],
  ["delay_threshold", 1, 60],
  ["check_interval", 1, 30],
  ["window", 15, 240],
];

function dbpFindEntity(hass, key, fallback) {
  for (const [id, e] of Object.entries(hass.entities || {})) {
    if (e.platform === "db_info_plus" && e.translation_key === key) return id;
  }
  return fallback;
}

function dbpRouteSwitches(hass) {
  const out = [];
  for (const [id, e] of Object.entries(hass.entities || {})) {
    if (e.platform !== "db_info_plus" || e.translation_key !== "auto_update" || !hass.states[id]) continue;
    const dev = e.device_id && hass.devices ? hass.devices[e.device_id] : null;
    const name = (dev && (dev.name_by_user || dev.name)) ||
      String(hass.states[id].attributes.friendly_name || id).replace(/\s*Automatisch aktualisieren$/, "");
    out.push({ id, name, on: hass.states[id].state === "on" });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

class DbInfoPlusSettingsCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  setConfig(config) {
    this._config = { ...config };
    if (this._hass) this._render();
  }

  get _t() {
    const lang = String((this._hass && (this._hass.locale?.language || this._hass.language)) || "de").slice(0, 2);
    return SETTINGS_TEXT[lang] || SETTINGS_TEXT.en;
  }

  _settingsEntity() {
    if (this._config.entity) return this._config.entity;
    const id = dbpFindEntity(this._hass, "settings", null);
    if (id) return id;
    const st = Object.values(this._hass.states).find(s => s.attributes && s.attributes.db_info_plus_settings);
    return st ? st.entity_id : null;
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    const id = this._settingsEntity();
    const st = id ? hass.states[id] : null;
    const sig = (st ? st.last_updated : "-") + "|" + Object.keys(hass.states).length + "|" +
      dbpRouteSwitches(hass).map(r => r.id + (r.on ? 1 : 0)).join(",");
    if (sig === this._sig) return;
    this._sig = sig;
    // only wait while the user is typing (text / number field); switches and
    // checkboxes must show the new state at once
    const a = this.shadowRoot.activeElement;
    if (a && a.tagName === "INPUT" && !["checkbox", "radio"].includes(a.type)) { this._pending = true; return; }
    this._render();
  }

  _set(values) {
    this._hass.callService("db_info_plus", "set_settings", values).catch(err => this._error(err));
  }

  _error(err) {
    const el = this.shadowRoot.getElementById("err");
    if (el) el.textContent = `⚠️ ${err.message || err}`;
  }

  _entities(domain) {
    return Object.keys(this._hass.states).filter(id => id.startsWith(domain + ".")).sort()
      .map(id => ({ id, name: this._hass.states[id].attributes.friendly_name || id }));
  }

  _notifyServices() {
    const svc = (this._hass.services && this._hass.services.notify) || {};
    const skip = new Set(["notify", "send_message", "persistent_notification"]);
    return Object.keys(svc).filter(s => !skip.has(s))
      .sort((a, b) => (b.startsWith("mobile_app_") - a.startsWith("mobile_app_")) || a.localeCompare(b))
      .map(s => "notify." + s);
  }

  _render() {
    const t = this._t;
    const id = this._settingsEntity();
    const st = id ? this._hass.states[id] : null;
    const title = this._config.title ?? t.title;
    if (!st) {
      this.shadowRoot.innerHTML = `<ha-card header="${esc(title)}"><div style="padding:16px">${esc(t.no_planner)}</div></ha-card>`;
      return;
    }
    const s = st.attributes;
    const list = v => (Array.isArray(v) ? v : String(v || "").split(",").map(x => x.trim()).filter(Boolean));
    const notify = list(s.notify_service);
    const targets = list(s.tts_targets);
    const scripts = list(s.voice_script);
    const mode = s.voice_mode || (scripts.length ? "script" : "tts");
    const opt = (items, cur) => `<option value="">${esc(t.none)}</option>` +
      items.map(i => `<option value="${esc(i.id)}"${i.id === cur ? " selected" : ""}>${esc(i.name)}</option>`).join("");
    const services = [...new Set(this._notifyServices().concat(notify))];
    const fetching = s.fetching !== false;
    const routes = dbpRouteSwitches(this._hass);
    const routeRows = routes.map(r => `
      <div class="head rt"><span class="grow">${esc(r.name)}</span>
        <label class="switch"><input type="checkbox" data-route="${esc(r.id)}"${r.on ? " checked" : ""}><span class="slider"></span></label></div>`).join("");
    const checks = (items, chosen, group) => items.map(i => `
      <label class="chk"><input type="checkbox" data-group="${group}" value="${esc(i.id)}"${chosen.includes(i.id) ? " checked" : ""}><span>${esc(i.name)}</span></label>`).join("");

    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        .wrap { padding: 4px 16px 16px; display: flex; flex-direction: column; }
        .sec { border-top: 1px solid var(--divider-color); padding: 12px 0; display: flex; flex-direction: column; gap: 10px; }
        .sec:first-child { border-top: none; }
        .head { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 1.02em; }
        .head ha-icon { color: var(--state-icon-color, var(--secondary-text-color)); }
        .head .grow { flex: 1; }
        .head.rt { font-weight: 400; font-size: .95em; }
        .help { color: var(--secondary-text-color); font-size: .85em; margin-top: -6px; }
        .sub { display: flex; flex-direction: column; gap: 8px; padding-left: 34px; }
        .sub.off { opacity: .45; pointer-events: none; }
        .chk { display: flex; align-items: center; gap: 10px; cursor: pointer; }
        .chk input { width: 18px; height: 18px; accent-color: var(--primary-color); }
        select, input[type=text], input[type=number] { font: inherit; color: var(--primary-text-color); background: var(--secondary-background-color, rgba(128,128,128,.15));
          border: 1px solid var(--divider-color); border-radius: 8px; padding: 8px 10px; width: 100%; box-sizing: border-box; }
        label.field { display: flex; flex-direction: column; gap: 4px; font-size: .85em; color: var(--secondary-text-color); }
        .seg { display: inline-flex; border: 1px solid var(--divider-color); border-radius: 10px; overflow: hidden; align-self: flex-start; }
        .seg button { border: none; background: transparent; color: var(--primary-text-color); padding: 7px 12px; font: inherit; cursor: pointer; }
        .seg button.on { background: var(--primary-color); color: var(--text-primary-color, #fff); font-weight: 700; }
        .num { display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; align-items: center; }
        .num .name { font-weight: 500; }
        .num .h { grid-column: 1; color: var(--secondary-text-color); font-size: .82em; }
        .num .box { grid-row: 1 / span 2; grid-column: 2; display: flex; align-items: center; gap: 6px; }
        .num input { width: 72px; text-align: center; }
        .unit { color: var(--secondary-text-color); font-size: .85em; }
        .switch { position: relative; width: 40px; height: 22px; flex: 0 0 auto; }
        .switch input { opacity: 0; width: 0; height: 0; }
        .slider { position: absolute; inset: 0; background: var(--disabled-color, #888); border-radius: 22px; transition: .2s; cursor: pointer; }
        .slider:before { content: ""; position: absolute; width: 16px; height: 16px; left: 3px; top: 3px; background: #fff; border-radius: 50%; transition: .2s; }
        .switch input:checked + .slider { background: var(--primary-color); }
        .switch input:checked + .slider:before { transform: translateX(18px); }
        .test { border: none; border-radius: 10px; background: var(--primary-color); color: var(--text-primary-color, #fff); font: inherit; font-weight: 700; padding: 10px; cursor: pointer; }
        .err { color: var(--error-color, #db4437); font-size: .9em; }
      </style>
      <ha-card header="${esc(title)}">
        <div class="wrap">
          <div class="sec">
            <div class="head"><ha-icon icon="${fetching ? "mdi:cloud-sync" : "mdi:cloud-off-outline"}"></ha-icon><span class="grow">${esc(t.fetch)}</span>
              <label class="switch"><input type="checkbox" data-key="fetching"${fetching ? " checked" : ""}><span class="slider"></span></label></div>
            <div class="help">${esc(t.fetch_help)}</div>
            ${routes.length ? `<div class="sub${fetching ? "" : " off"}"><div class="help" style="margin-top:0">${esc(t.routes)}</div>${routeRows}</div>` : ""}
          </div>

          <div class="sec">
            <div class="head"><ha-icon icon="mdi:cellphone-message"></ha-icon><span class="grow">${esc(t.push)}</span>
              <label class="switch"><input type="checkbox" data-key="push_on"${s.push_on ? " checked" : ""}><span class="slider"></span></label></div>
            <div class="sub${s.push_on ? "" : " off"}">
              <div class="help">${esc(t.push_help)}</div>
              ${checks(services.map(x => ({ id: x, name: x.replace(/^notify\.(mobile_app_)?/, "") })), notify, "notify_service")}
            </div>
          </div>

          <div class="sec">
            <div class="head"><ha-icon icon="mdi:account-voice"></ha-icon><span class="grow">${esc(t.voice)}</span>
              <label class="switch"><input type="checkbox" data-key="voice_on"${s.voice_on ? " checked" : ""}><span class="slider"></span></label></div>
            <div class="sub${s.voice_on ? "" : " off"}">
              <div class="seg"><button data-mode="script" class="${mode === "script" ? "on" : ""}">${esc(t.mode_script)}</button><button data-mode="tts" class="${mode === "tts" ? "on" : ""}">${esc(t.mode_tts)}</button></div>
              ${mode === "script" ? `
                <label class="field">${esc(t.mode_script)}<select data-key="voice_script">${opt(this._entities("script"), scripts[0] || "")}</select></label>
                <div class="help" style="margin-top:0">${esc(t.script_help)}</div>` : `
                <label class="field">${esc(t.tts_entity)}<select data-key="tts_entity">${opt(this._entities("tts"), s.tts_entity || "")}</select></label>
                <div class="field" style="font-size:.85em;color:var(--secondary-text-color)">${esc(t.tts_targets)}</div>
                ${checks(this._entities("media_player"), targets, "tts_targets")}
                <label class="field">${esc(t.tts_voice)}<input type="text" data-key="tts_voice" value="${esc(s.tts_voice || "")}" placeholder="${esc(t.tts_voice_ph)}"></label>`}
              <label class="field">${esc(t.language)}<select data-key="language">
                ${[["", t.auto], ["de", "Deutsch"], ["en", "English"]].map(([v, l]) => `<option value="${v}"${(s.language || "") === v ? " selected" : ""}>${esc(l)}</option>`).join("")}
              </select></label>
            </div>
          </div>

          <div class="sec">
            <div class="head"><ha-icon icon="mdi:timer-cog-outline"></ha-icon><span class="grow">${esc(t.times)}</span></div>
            ${NUMBER_SETTINGS.map(([key, lo, hi]) => `
              <div class="num"><span class="name">${esc(t[key])}</span>
                <span class="box"><input type="number" min="${lo}" max="${hi}" step="1" data-key="${key}" value="${esc(s[key])}"><span class="unit">${esc(t.min)}</span></span>
                <span class="h">${esc(t[key + "_help"])}</span></div>`).join("")}
          </div>

          <div class="sec">
            <label class="field">${esc(t.me)}<select data-key="me">${opt(this._entities("person").concat(this._entities("device_tracker")), s.me || "")}</select></label>
            <button class="test" data-act="test">${esc(t.test)}</button>
            <div class="err" id="err"></div>
          </div>
        </div>
      </ha-card>`;

    const r = this.shadowRoot;
    r.querySelectorAll("input[type=checkbox][data-key]").forEach(el => el.addEventListener("change", () => this._set({ [el.dataset.key]: el.checked })));
    r.querySelectorAll("input[type=checkbox][data-route]").forEach(el => el.addEventListener("change", () =>
      this._hass.callService("switch", el.checked ? "turn_on" : "turn_off", { entity_id: el.dataset.route }).catch(err => this._error(err))));
    r.querySelectorAll("input[type=checkbox][data-group]").forEach(el => el.addEventListener("change", () => {
      const group = el.dataset.group;
      const vals = [...r.querySelectorAll(`input[data-group="${group}"]:checked`)].map(x => x.value);
      this._set({ [group]: vals });
    }));
    r.querySelectorAll("select[data-key]").forEach(el => el.addEventListener("change", () => this._set({ [el.dataset.key]: el.value })));
    r.querySelectorAll("input[type=number][data-key], input[type=text][data-key]").forEach(el => {
      const commit = () => {
        let v = el.value;
        if (el.type === "number") {
          const n = parseInt(v, 10);
          if (isNaN(n)) return;
          v = Math.min(parseInt(el.max, 10), Math.max(parseInt(el.min, 10), n));
          el.value = v;
        }
        this._set({ [el.dataset.key]: v });
        if (this._pending) { this._pending = false; setTimeout(() => this._render(), 0); }
      };
      el.addEventListener("change", commit);
      el.addEventListener("keydown", e => { if (e.key === "Enter") el.blur(); });
    });
    r.querySelectorAll("[data-mode]").forEach(el => el.addEventListener("click", () => this._set({ voice_mode: el.dataset.mode })));
    r.querySelector("[data-act=test]").addEventListener("click", ev => {
      this._hass.callService("db_info_plus", "test_alert", {}).then(() => { ev.target.textContent = t.sent; setTimeout(() => { ev.target.textContent = t.test; }, 2500); })
        .catch(err => this._error(err));
    });
  }

  getCardSize() { return 10; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }
  static getConfigElement() { return document.createElement("db-info-plus-search-card-editor"); }
  static getStubConfig() { return {}; }
}
customElements.define("db-info-plus-settings-card", DbInfoPlusSettingsCard);

window.customCards.push({
  type: "db-info-plus-settings-card",
  name: "DB Info Plus – Erinnerungen / Alerts",
  description: "Push, Sprachansage (Skript oder TTS), Zeiten und Test der Erinnerungen von DB Info Plus",
  preview: false,
});
