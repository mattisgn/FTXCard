class SwegonModbusAirflowCard extends HTMLElement {
  static getConfigElement() {
    return document.createElement("swegon-modbus-airflow-card-editor");
  }

  static getStubConfig(hass) {
    const findEntity = (domain, suffix) => {
      const fallback = `${domain}.swegon_${suffix}`;
      if (!hass || !hass.states) return fallback;
      const keys = Object.keys(hass.states);
      const swegonMatch = keys.find(
        (id) => id.startsWith(`${domain}.swegon`) && id.endsWith(`_${suffix}`)
      );
      if (swegonMatch) return swegonMatch;
      const anyMatch = keys.find(
        (id) => id.startsWith(`${domain}.`) && id.endsWith(`_${suffix}`)
      );
      return anyMatch || fallback;
    };

    return {
      title: "Swegon CASA R5h",
      climate_entity: findEntity("climate", "casa_r5h"),
      mode_select_entity: findEntity("select", "operating_mode"),
      outdoor_temp_entity: findEntity("sensor", "fresh_air_temperature"),
      pre_reheat_temp_entity: findEntity("sensor", "supply_air_before_re_heater_temperature"),
      supply_temp_entity: findEntity("sensor", "heated_supply_air_temperature"),
      extract_temp_entity: findEntity("sensor", "extract_air_temperature"),
      exhaust_temp_entity: findEntity("sensor", "exhaust_air_temperature"),
      supply_flow_entity: findEntity("sensor", "supply_air_flow"),
      extract_flow_entity: findEntity("sensor", "exhaust_air_flow"),
      supply_fan_entity: findEntity("sensor", "supply_fan_speed"),
      extract_fan_entity: findEntity("sensor", "extract_fan_speed"),
      reheat_entity: findEntity("sensor", "re_heater_output"),
      efficiency_entity: findEntity("sensor", "heat_exchanger_efficiency"),
      heat_recovery_entity: findEntity("sensor", "recovered_heat_power"),
      humidity_entity: findEntity("sensor", "air_rh"),
      night_cooling_active_entity: findEntity("binary_sensor", "summer_night_cooling_active"),
      fireplace_switch_entity: findEntity("switch", "fireplace_function"),
      alarm_entity: findEntity("binary_sensor", "active_alarm"),
    };
  }

  setConfig(config) {
    this._config = {
      ...SwegonModbusAirflowCard.getStubConfig(this._hass),
      ...config,
    };
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
    }
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    this._render();
  }

  _val(entityId, fallback = null) {
    if (!this._hass || !entityId || !this._hass.states[entityId]) return fallback;
    const st = this._hass.states[entityId].state;
    if (st === "unavailable" || st === "unknown" || st === "") return fallback;
    return st;
  }

  _num(entityId, decimals = 1) {
    const raw = this._val(entityId, null);
    if (raw === null) return null;
    const n = parseFloat(raw);
    return Number.isNaN(n) ? null : Number(n.toFixed(decimals));
  }

  _tempColor(t) {
    if (t === null) return "#94a3b8";
    if (t <= 0) return "#38bdf8";
    if (t <= 10) return "#60a5fa";
    if (t <= 17) return "#34d399";
    if (t <= 22) return "#fbbf24";
    return "#f97316";
  }

  _adjustTemp(delta) {
    if (!this._hass || !this._config.climate_entity) return;
    const st = this._hass.states[this._config.climate_entity];
    if (!st) return;
    const cur = parseFloat(st.attributes.temperature ?? 20);
    const step = parseFloat(st.attributes.target_temp_step ?? 1.0);
    const next = Math.round((cur + delta * step) * 2) / 2;
    this._hass.callService("climate", "set_temperature", {
      entity_id: this._config.climate_entity,
      temperature: next,
    });
  }

  _selectOption(option) {
    if (!this._hass) return;
    if (this._config.mode_select_entity && this._hass.states[this._config.mode_select_entity]) {
      this._hass.callService("select", "select_option", {
        entity_id: this._config.mode_select_entity,
        option,
      });
    } else if (this._config.climate_entity && this._hass.states[this._config.climate_entity]) {
      if (option === "Stopped") {
        this._hass.callService("climate", "set_hvac_mode", {
          entity_id: this._config.climate_entity,
          hvac_mode: "off",
        });
      } else {
        this._hass.callService("climate", "set_fan_mode", {
          entity_id: this._config.climate_entity,
          fan_mode: option,
        });
      }
    }
  }

  _toggleFireplace() {
    if (!this._hass || !this._config.fireplace_switch_entity) return;
    this._hass.callService("switch", "toggle", {
      entity_id: this._config.fireplace_switch_entity,
    });
  }

  _render() {
    if (!this.shadowRoot || !this._config) return;

    const tOA = this._num(this._config.outdoor_temp_entity, 1);
    const tPre = this._num(this._config.pre_reheat_temp_entity, 1);
    const tSA = this._num(this._config.supply_temp_entity, 1);
    const tEA = this._num(this._config.extract_temp_entity, 1);
    let tEX = this._num(this._config.exhaust_temp_entity, 1);
    const tRotorOut = tPre !== null ? tPre : tSA;

    if (tEX === null && tEA !== null && tRotorOut !== null && tOA !== null) {
      tEX = Number(Math.max(tOA, tEA - Math.max(0, tRotorOut - tOA)).toFixed(1));
    }

    const qSA = this._num(this._config.supply_flow_entity, 0);
    const qEA = this._num(this._config.extract_flow_entity, 0);
    const fSA = this._num(this._config.supply_fan_entity, 0);
    const fEA = this._num(this._config.extract_fan_entity, 0);
    const rh = this._num(this._config.humidity_entity, 0);
    const reheatPct = this._num(this._config.reheat_entity, 0);

    let eff = this._num(this._config.efficiency_entity, 0);
    if (eff === null && tOA !== null && tRotorOut !== null && tEA !== null && Math.abs(tEA - tOA) >= 1.5) {
      eff = Math.round(Math.max(0, Math.min(100, ((tRotorOut - tOA) / (tEA - tOA)) * 100)));
    }

    let recW = this._num(this._config.heat_recovery_entity, 0);
    if (recW === null && tOA !== null && tRotorOut !== null && qSA !== null && qSA > 0) {
      recW = Math.round(1.206 * qSA * Math.max(0, tRotorOut - tOA));
    }
    const recDisplay =
      recW === null ? "–" : recW >= 1000 ? `${(recW / 1000).toFixed(2)} kW` : `${recW} W`;
    const estDailyKwh =
      recW !== null && recW > 0 ? `${((recW * 24) / 1000).toFixed(1)} kWh/day` : null;

    const deltaT =
      tOA !== null && tRotorOut !== null ? Number((tRotorOut - tOA).toFixed(1)) : null;

    const climateState = this._hass?.states[this._config.climate_entity];
    const targetTemp = climateState?.attributes?.temperature ?? null;
    const isOff = climateState?.state === "off";
    const alarmOn = this._val(this._config.alarm_entity, "off") === "on";
    const nightCoolOn = this._val(this._config.night_cooling_active_entity, "off") === "on";
    const fireplaceOn = this._val(this._config.fireplace_switch_entity, null) === "on";
    const hasFireplace = Boolean(this._hass?.states[this._config.fireplace_switch_entity]);

    const presetOptions =
      this._hass?.states[this._config.mode_select_entity]?.attributes?.options ||
      ["Stopped", ...(climateState?.attributes?.fan_modes || ["Away", "Home", "Boost", "Travelling"])];
    const currentMode =
      this._hass?.states[this._config.mode_select_entity]?.state ||
      (isOff ? "Stopped" : climateState?.attributes?.fan_mode || "");

    const activity = fSA ?? (qSA ? Math.min(100, qSA) : isOff ? 0 : 50);
    const animDur =
      activity <= 0 || isOff ? "0s" : `${Math.max(0.95, 4.0 - (activity / 100) * 2.8).toFixed(2)}s`;
    const wheelDur = eff && eff > 5 && !isOff && !nightCoolOn ? "6s" : "0s";

    const cOA = this._tempColor(tOA);
    const cSA = this._tempColor(tSA);
    const cEA = this._tempColor(tEA);
    const cEX = this._tempColor(tEX);
    const effBar = eff !== null ? Math.max(0, Math.min(100, eff)) : 0;

    this.shadowRoot.innerHTML = `
      <style>
        :host { display: block; }
        ha-card {
          padding: 18px;
          border-radius: 18px;
          background: var(--ha-card-background, var(--card-background-color, #1e293b));
          color: var(--primary-text-color, #f8fafc);
          box-shadow: var(--ha-card-box-shadow, 0 6px 20px rgba(0,0,0,0.18));
          font-family: var(--paper-font-body1_-_font-family, system-ui, sans-serif);
        }
        .header { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
        .title-wrap { display: flex; align-items: center; gap: 10px; }
        .brand-mark { width: 34px; height: 34px; flex-shrink: 0; }
        .title { font-size: 1.12rem; font-weight: 700; line-height: 1.15; }
        .subtitle { font-size: 0.68rem; opacity: 0.66; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
        .badges { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
        .badge { padding: 4px 10px; border-radius: 999px; font-size: 0.75rem; font-weight: 600; background: rgba(148,163,184,0.16); }
        .badge.ok { background: rgba(16,185,129,0.18); color: #10b981; }
        .badge.cool { background: rgba(56,189,248,0.20); color: #38bdf8; }
        .badge.heat { background: rgba(249,115,22,0.20); color: #fb923c; }
        .badge.alarm { background: rgba(239,68,68,0.22); color: #ef4444; animation: pulse 1.4s infinite; }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
        .kpi-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 12px; }
        .kpi { background: rgba(148,163,184,0.09); border: 1px solid rgba(148,163,184,0.15); border-radius: 12px; padding: 10px; text-align: center; }
        .kpi-label { font-size: 0.7rem; opacity: 0.72; text-transform: uppercase; letter-spacing: 0.04em; }
        .kpi-val { font-size: 1.18rem; font-weight: 700; margin-top: 2px; }
        .kpi-sub { font-size: 0.68rem; opacity: 0.68; margin-top: 2px; }
        .kpi-val.green { color: #10b981; }
        .kpi-val.amber { color: #f59e0b; }
        .eff-bar-track { height: 5px; border-radius: 999px; background: rgba(148,163,184,0.2); margin-top: 6px; overflow: hidden; }
        .eff-bar-fill { height: 100%; width: ${effBar}%; background: linear-gradient(90deg, #38bdf8, #10b981); border-radius: 999px; }
        .diagram-wrap { width: 100%; margin: 4px 0 12px; }
        svg.flow-svg { width: 100%; height: auto; display: block; }
        .flow-line { stroke-dasharray: 10 10; animation: dash linear infinite; animation-duration: ${animDur}; }
        @keyframes dash { to { stroke-dashoffset: -40; } }
        .hx-wheel { transform-origin: 260px 120px; animation: spin linear infinite; animation-duration: ${wheelDur}; }
        @keyframes spin { to { transform: rotate(360deg); } }
        .controls { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; padding-top: 12px; border-top: 1px solid rgba(148,163,184,0.16); }
        .temp-ctrl { display: flex; align-items: center; gap: 8px; }
        .btn { border: 1px solid rgba(148,163,184,0.25); background: rgba(148,163,184,0.12); color: inherit; border-radius: 10px; padding: 6px 11px; font-size: 0.82rem; font-weight: 600; cursor: pointer; }
        .btn:hover { background: rgba(148,163,184,0.25); }
        .btn.active { background: #0ea5e9; border-color: #0ea5e9; color: #fff; }
        .btn.fire.active { background: #f97316; border-color: #f97316; color: #fff; }
        .modes { display: flex; flex-wrap: wrap; gap: 6px; }
      </style>

      <ha-card>
        <div class="header">
          <div class="title-wrap">
            <svg class="brand-mark" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="swgBg" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#004884"/>
                  <stop offset="100%" stop-color="#0276BE"/>
                </linearGradient>
              </defs>
              <rect x="2" y="2" width="60" height="60" rx="15" fill="url(#swgBg)" stroke="rgba(125,211,252,0.5)" stroke-width="1.5"/>
              <path d="M 10 20 C 20 20, 23 28, 32 32" fill="none" stroke="#7dd3fc" stroke-width="4.5" stroke-linecap="round"/>
              <path d="M 32 32 C 41 36, 44 44, 54 44" fill="none" stroke="#34d399" stroke-width="4.5" stroke-linecap="round"/>
              <path d="M 54 22 C 44 22, 41 28, 32 32" fill="none" stroke="#fbbf24" stroke-width="4.5" stroke-linecap="round"/>
              <path d="M 32 32 C 23 36, 20 44, 10 44" fill="none" stroke="#38bdf8" stroke-width="4.5" stroke-linecap="round"/>
              <circle cx="32" cy="32" r="14" fill="#ffffff"/>
              <circle cx="32" cy="32" r="11.2" fill="#0a2a4e"/>
              <circle cx="32" cy="32" r="4.5" fill="#ffffff"/>
              <circle cx="32" cy="32" r="2.2" fill="#10b981"/>
              <path d="M 46 14 C 46 8, 51 7, 56 6 C 55 12, 51 15, 46 14 Z" fill="#4ade80"/>
            </svg>
            <div>
              <div class="title">${this._config.title}</div>
              <div class="subtitle">Modbus RTU · Heat Recovery Ventilation</div>
            </div>
          </div>
          <div class="badges">
            ${rh !== null ? `<span class="badge">💧 ${rh}% RH</span>` : ""}
            ${nightCoolOn ? `<span class="badge cool">🌙 Night Cooling</span>` : ""}
            ${reheatPct !== null && reheatPct > 0 ? `<span class="badge heat">🔥 Re-Heat ${reheatPct}%</span>` : ""}
            <span class="badge ${alarmOn ? "alarm" : "ok"}">
              ${alarmOn ? "⚠ Alarm" : isOff ? "⏸ Stopped" : "✓ Running"}
            </span>
          </div>
        </div>

        <div class="kpi-row">
          <div class="kpi">
            <div class="kpi-label">Recovered Heat</div>
            <div class="kpi-val amber">${recDisplay}</div>
            ${estDailyKwh ? `<div class="kpi-sub">≈ ${estDailyKwh}</div>` : `<div class="kpi-sub">Free thermal power</div>`}
          </div>
          <div class="kpi">
            <div class="kpi-label">HRV Efficiency</div>
            <div class="kpi-val green">${eff !== null ? `${eff}%` : "–"}</div>
            <div class="eff-bar-track"><div class="eff-bar-fill"></div></div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Free Temp Lift</div>
            <div class="kpi-val">${deltaT !== null ? `${deltaT >= 0 ? "+" : ""}${deltaT} °C` : "–"}</div>
            <div class="kpi-sub">${tPre !== null ? `After Rotor: ${tPre} °C` : "Fresh → Supply"}</div>
          </div>
        </div>

        <div class="diagram-wrap">
          <svg class="flow-svg" viewBox="0 0 520 240" xmlns="http://www.w3.org/2000/svg">
            <text x="20" y="20" fill="currentColor" opacity="0.55" font-size="11" font-weight="700">OUTDOOR</text>
            <text x="444" y="20" fill="currentColor" opacity="0.55" font-size="11" font-weight="700">INDOOR</text>

            <rect x="195" y="42" width="130" height="156" rx="16"
                  fill="rgba(148,163,184,0.10)" stroke="rgba(148,163,184,0.35)" stroke-width="2"/>

            <path d="M 24 72 L 215 72 L 305 168 L 496 168"
                  fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>
            <path class="flow-line" d="M 24 72 L 215 72 L 260 120"
                  fill="none" stroke="${cOA}" stroke-width="5" stroke-linecap="round"/>
            <path class="flow-line" d="M 260 120 L 305 168 L 496 168"
                  fill="none" stroke="${cSA}" stroke-width="5" stroke-linecap="round"/>

            <path d="M 496 72 L 305 72 L 215 168 L 24 168"
                  fill="none" stroke="rgba(148,163,184,0.18)" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/>
            <path class="flow-line" d="M 496 72 L 305 72 L 260 120"
                  fill="none" stroke="${cEA}" stroke-width="5" stroke-linecap="round"/>
            <path class="flow-line" d="M 260 120 L 215 168 L 24 168"
                  fill="none" stroke="${cEX}" stroke-width="5" stroke-linecap="round"/>

            <g class="hx-wheel">
              <circle cx="260" cy="120" r="32" fill="#0f172a" stroke="${nightCoolOn ? "#38bdf8" : "#10b981"}" stroke-width="3"/>
              <line x1="260" y1="88" x2="260" y2="152" stroke="${nightCoolOn ? "#38bdf8" : "#10b981"}" stroke-width="2" opacity="0.65"/>
              <line x1="228" y1="120" x2="292" y2="120" stroke="${nightCoolOn ? "#38bdf8" : "#10b981"}" stroke-width="2" opacity="0.65"/>
              <line x1="238" y1="98" x2="282" y2="142" stroke="${nightCoolOn ? "#38bdf8" : "#10b981"}" stroke-width="2" opacity="0.65"/>
              <line x1="282" y1="98" x2="238" y2="142" stroke="${nightCoolOn ? "#38bdf8" : "#10b981"}" stroke-width="2" opacity="0.65"/>
            </g>
            <circle cx="260" cy="120" r="17" fill="#0f172a"/>
            <text x="260" y="124" text-anchor="middle" fill="${nightCoolOn ? "#38bdf8" : "#10b981"}" font-size="11" font-weight="700">
              ${nightCoolOn ? "COOL" : eff !== null ? `${eff}%` : "HRV"}
            </text>

            <rect x="16" y="34" width="132" height="46" rx="10" fill="rgba(15,23,42,0.85)" stroke="${cOA}" stroke-width="1.6"/>
            <text x="26" y="51" fill="currentColor" opacity="0.78" font-size="10">Fresh Air →</text>
            <text x="26" y="70" fill="${cOA}" font-size="15" font-weight="700">${tOA !== null ? `${tOA} °C` : "–"}</text>

            <rect x="372" y="34" width="132" height="54" rx="10" fill="rgba(15,23,42,0.85)" stroke="${cEA}" stroke-width="1.6"/>
            <text x="382" y="50" fill="currentColor" opacity="0.78" font-size="10">← Extract Air</text>
            <text x="382" y="68" fill="${cEA}" font-size="15" font-weight="700">${tEA !== null ? `${tEA} °C` : "–"}</text>
            <text x="382" y="81" fill="currentColor" opacity="0.72" font-size="9.5">
              ${fEA !== null ? `Fan ${fEA}%` : ""}${qEA !== null ? ` · ${qEA} l/s` : ""}
            </text>

            <rect x="16" y="158" width="132" height="46" rx="10" fill="rgba(15,23,42,0.85)" stroke="${cEX}" stroke-width="1.6"/>
            <text x="26" y="175" fill="currentColor" opacity="0.78" font-size="10">← Exhaust Air</text>
            <text x="26" y="194" fill="${cEX}" font-size="15" font-weight="700">${tEX !== null ? `${tEX} °C` : "–"}</text>

            <rect x="372" y="152" width="132" height="56" rx="10" fill="rgba(15,23,42,0.85)" stroke="${cSA}" stroke-width="1.6"/>
            <text x="382" y="168" fill="currentColor" opacity="0.78" font-size="10">Heated Supply →</text>
            <text x="382" y="186" fill="${cSA}" font-size="15" font-weight="700">${tSA !== null ? `${tSA} °C` : "–"}</text>
            <text x="382" y="200" fill="currentColor" opacity="0.72" font-size="9.5">
              ${fSA !== null ? `Fan ${fSA}%` : ""}${qSA !== null ? ` · ${qSA} l/s` : ""}
            </text>
          </svg>
        </div>

        <div class="controls">
          <div class="temp-ctrl">
            <button class="btn" id="temp-down" title="Decrease setpoint">−</button>
            <div>
              <div style="font-size:0.7rem;opacity:0.7;">Setpoint</div>
              <div style="font-weight:700;font-size:0.98rem;">
                ${targetTemp !== null ? `${targetTemp} °C` : "–"}
              </div>
            </div>
            <button class="btn" id="temp-up" title="Increase setpoint">+</button>
          </div>

          <div class="modes">
            ${presetOptions
              .map(
                (opt) =>
                  `<button class="btn mode-btn ${opt === currentMode ? "active" : ""}" data-opt="${opt}">${opt}</button>`
              )
              .join("")}
            ${
              hasFireplace
                ? `<button class="btn fire ${fireplaceOn ? "active" : ""}" id="fire-btn">🔥 Fireplace</button>`
                : ""
            }
          </div>
        </div>
      </ha-card>
    `;

    this.shadowRoot.getElementById("temp-down")?.addEventListener("click", () => this._adjustTemp(-1));
    this.shadowRoot.getElementById("temp-up")?.addEventListener("click", () => this._adjustTemp(1));
    this.shadowRoot.getElementById("fire-btn")?.addEventListener("click", () => this._toggleFireplace());
    this.shadowRoot.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        this._selectOption(ev.currentTarget.getAttribute("data-opt"));
      });
    });
  }

  getCardSize() {
    return 5;
  }
}

class SwegonModbusAirflowCardEditor extends HTMLElement {
  setConfig(config) {
    this._config = config;
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._form) this._form.hass = hass;
  }

  _render() {
    if (!this._config) return;
    if (!this._form) {
      this._form = document.createElement("ha-form");
      this._form.schema = [
        { name: "title", selector: { text: {} } },
        { name: "climate_entity", selector: { entity: { domain: "climate" } } },
        { name: "mode_select_entity", selector: { entity: { domain: "select" } } },
        { name: "outdoor_temp_entity", selector: { entity: { domain: "sensor" } } },
        { name: "pre_reheat_temp_entity", selector: { entity: { domain: "sensor" } } },
        { name: "supply_temp_entity", selector: { entity: { domain: "sensor" } } },
        { name: "extract_temp_entity", selector: { entity: { domain: "sensor" } } },
        { name: "exhaust_temp_entity", selector: { entity: { domain: "sensor" } } },
        { name: "supply_flow_entity", selector: { entity: { domain: "sensor" } } },
        { name: "extract_flow_entity", selector: { entity: { domain: "sensor" } } },
        { name: "supply_fan_entity", selector: { entity: { domain: "sensor" } } },
        { name: "extract_fan_entity", selector: { entity: { domain: "sensor" } } },
        { name: "reheat_entity", selector: { entity: { domain: "sensor" } } },
        { name: "efficiency_entity", selector: { entity: { domain: "sensor" } } },
        { name: "heat_recovery_entity", selector: { entity: { domain: "sensor" } } },
        { name: "humidity_entity", selector: { entity: { domain: "sensor" } } },
        { name: "night_cooling_active_entity", selector: { entity: { domain: "binary_sensor" } } },
        { name: "fireplace_switch_entity", selector: { entity: { domain: "switch" } } },
        { name: "alarm_entity", selector: { entity: { domain: "binary_sensor" } } },
      ];
      this._form.computeLabel = (s) => s.name;
      this._form.addEventListener("value-changed", (ev) => {
        this.dispatchEvent(
          new CustomEvent("config-changed", {
            detail: { config: ev.detail.value },
            bubbles: true,
            composed: true,
          })
        );
      });
      this.appendChild(this._form);
    }
    this._form.data = this._config;
    if (this._hass) this._form.hass = this._hass;
  }
}

if (!customElements.get("swegon-modbus-airflow-card")) {
  customElements.define("swegon-modbus-airflow-card", SwegonModbusAirflowCard);
}
if (!customElements.get("swegon-modbus-airflow-card-editor")) {
  customElements.define("swegon-modbus-airflow-card-editor", SwegonModbusAirflowCardEditor);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "swegon-modbus-airflow-card")) {
  window.customCards.push({
    type: "swegon-modbus-airflow-card",
    name: "Swegon CASA HRV Airflow & Heat Recovery",
    description: "Visual HRV airflow diagram with temperatures, efficiency, heat recovery, and Night Cooling.",
  });
}
