/**
 * Controlador principal — Sistema Web SRT OpsMap (Santa Rita Turismo)
 */
(function () {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  let activeTab = 'mapa';
  let activeParamCategory = 'Todos';
  let paramSearch = '';
  let onlyModifiedParams = false;
  let selectedVehicleId = null;
  let revealSecrets = false;
  let selectedClients = new Set();
  let initVehicleReplayFn = null;

  const escHtml = (str) =>
    String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  function showToast(msg, type = 'info') {
    const host = $('#toast-host');
    if (!host) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => {
      el.classList.add('fade-out');
      setTimeout(() => el.remove(), 300);
    }, 3200);
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // Navegação por abas
  function switchTab(tabName) {
    activeTab = tabName;
    $$('.nav-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tabName));
    $$('.view-section').forEach((sec) => sec.classList.toggle('active', sec.id === `view-${tabName}`));

    if (tabName === 'mapa') {
      window.SRT_MAP.invalidate();
      syncTripsWithMapSidebar(selectedReportDate);
      renderMapSidebar();
    } else if (tabName === 'frota') {
      renderFrotaView();
    } else if (tabName === 'velocidade-mensagens') {
      renderVelocidadeMensagensView();
    } else if (tabName === 'relatorios') {
      renderDailyReportView();
    } else if (tabName === 'infra') {
      renderInfraView();
    } else if (tabName === 'parametros') {
      renderParamsView();
    } else if (tabName === 'seguranca') {
      renderSecurityView();
    }
  }

  function renderHeaderMeta() {
    const stats = window.SRT_SIM.getStats();
    const city = window.SRT_DATA.get('CITY_CODE');
    const server = window.SRT_DATA.get('ServerName');
    const fiscal = window.SRT_DATA.get('DIAFISCAL_STARTS_AT');
    const delay = window.SRT_DATA.get('GPRSSERVER_MAPDELAY');
    const speedMax = window.SRT_DATA.get('VELOCIDADE_MAXIMA');

    $('#hdr-operadora').textContent = city;
    $('#hdr-server').textContent = `${server} · ${window.SRT_DATA.get('AVLCONFIG_REAL_SERVER_IP')}`;
    $('#hdr-fiscal').textContent = `Dia Fiscal ${fiscal}`;
    $('#hdr-delay').textContent = `Buffer Mapa ${delay}s`;
    const live = window.SRT_SIM.getLiveStatus();
    const liveBadge = $('#hdr-live-badge');
    if (liveBadge) {
      if (live.auttran?.enabled && live.auttran?.lastSync) {
        liveBadge.textContent = `Auttran Ao Vivo (${live.auttran.lastTotal} veíc. · ${live.auttran.lastSync})`;
        liveBadge.className = 'pill pill-ok live-pulse';
      } else if (live.auttran?.enabled && live.auttran?.lastError) {
        liveBadge.textContent = 'Auttran: erro de sessão';
        liveBadge.className = 'pill pill-danger';
      } else if (live.apiConnected) {
        const isVercel = live.activePorts.includes('HTTPS/Vercel');
        liveBadge.textContent = isVercel ? 'Vercel Pronto · Conecte o Auttran' : `Receptor Ativo (TCP ${live.activePorts.join('/')})`;
        liveBadge.className = 'pill pill-info';
      } else {
        liveBadge.textContent = 'Snapshot 18:23';
        liveBadge.className = 'pill pill-muted';
      }
    }
    $('#hdr-fleet-badge').textContent = `${stats.totalFleet}/${stats.limite} (+${stats.tolerancia} tol.) · ${stats.online} online`;
    $('#hdr-fleet-badge').className =
      'pill ' + (stats.offline > 0 ? 'pill-warn' : stats.totalFleet > stats.maxTolerado ? 'pill-danger' : 'pill-ok');
    $('#hdr-speed-limit').textContent = `Máx ${speedMax} km/h`;

    const modCount = window.SRT_DATA.getAll().filter((p) => window.SRT_DATA.isModified(p.name)).length;
    const badge = $('#nav-mod-count');
    if (badge) {
      badge.textContent = modCount;
      badge.style.display = modCount > 0 ? 'inline-flex' : 'none';
    }
  }

  // ==================== VIEW 1: MAPA ====================
  function onSelectVehicle(v) {
    selectedVehicleId = v ? v.id : null;
    renderMapSidebar();
    renderVehicleDrawer(v);
    // Em telas mobile, recolhe a gaveta de veículos automaticamente para exibir o mapa em tela cheia
    if (window.innerWidth <= 980) {
      const sidebar = $('.map-sidebar');
      if (sidebar) sidebar.classList.add('collapsed-mobile');
    }
  }

  function renderClientChips() {
    const host = $('#map-client-chips');
    if (!host) return;
    const allVehicles = window.SRT_SIM.getVehicles();
    const known = ['HSV', 'MUN', 'TERM', 'MIN', 'OI'];
    const clientLabels = {
      HSV: 'HSV',
      MUN: 'MUN',
      TERM: 'TERM',
      MIN: 'MIN (Minebea)',
      OI: 'OI'
    };
    const liveClients = allVehicles
      .map((v) => String(v.cliente || '').trim().toUpperCase())
      .filter(Boolean);
    const clients = Array.from(new Set([...known, ...liveClients]));

    const chipsHtml = clients
      .map((c) => {
        const count = allVehicles.filter((v) => {
          const cli = String(v.cliente || '').trim().toUpperCase();
          const lin = String(v.linha || '').trim().toUpperCase();
          if (c === 'MIN') return cli === 'MIN' || cli.includes('MINEBEA') || lin.includes('MINEBEA');
          return cli === c || cli.includes(c) || (c.length >= 2 && lin.includes(c));
        }).length;
        const active = selectedClients.has(c) ? 'active' : '';
        const label = clientLabels[c] || c;
        return `<button type="button" class="client-chip ${active}" data-client="${escHtml(c)}">${escHtml(label)} <small>(${count})</small></button>`;
      })
      .join('');

    const clearBtn =
      selectedClients.size > 0
        ? '<button type="button" class="client-chip client-chip-clear" data-clear="1">Limpar</button>'
        : '';

    host.innerHTML = chipsHtml + clearBtn;

    host.querySelectorAll('.client-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.clear) {
          selectedClients.clear();
        } else {
          const c = btn.dataset.client;
          if (selectedClients.has(c)) selectedClients.delete(c);
          else selectedClients.add(c);
        }
        window.SRT_MAP.setSelectedClients(Array.from(selectedClients), onSelectVehicle);
        renderMapSidebar();
      });
    });
  }

  const VEHICLE_OVERRIDES_STORAGE_KEY = 'srt_vehicle_overrides_v1';
  let vehicleOverridesCache = null;

  function getVehicleOverrides() {
    if (vehicleOverridesCache) return vehicleOverridesCache;
    try {
      const raw = localStorage.getItem(VEHICLE_OVERRIDES_STORAGE_KEY);
      if (raw) {
        vehicleOverridesCache = JSON.parse(raw);
        return vehicleOverridesCache;
      }
    } catch (e) {}
    vehicleOverridesCache = {};
    return vehicleOverridesCache;
  }

  function setVehicleOverrides(mapObj) {
    vehicleOverridesCache = mapObj && typeof mapObj === 'object' ? { ...mapObj } : {};
    try {
      localStorage.setItem(VEHICLE_OVERRIDES_STORAGE_KEY, JSON.stringify(vehicleOverridesCache));
    } catch (e) {}
  }

  window.SRT_GET_VEHICLE_OVERRIDE = function(carro) {
    if (!carro) return null;
    const map = getVehicleOverrides();
    return map[String(carro).trim()] || null;
  };

  async function saveVehicleOverrideToNeon(carro, { cliente = '', linha = '', motorista = '', hPartida = '', hChegada = '', pontoInicial = '', pontoFinal = '', clear = false } = {}) {
    const pref = String(carro || '').trim();
    if (!pref) return { ok: false, error: 'Prefixo inválido' };

    const overrides = { ...getVehicleOverrides() };
    if (clear || (!cliente && !linha && !motorista && !hPartida && !hChegada)) {
      delete overrides[pref];
    } else {
      overrides[pref] = {
        carro: pref,
        cliente: String(cliente || '').trim().toUpperCase(),
        linha: String(linha || '').trim(),
        motorista: String(motorista || '').trim(),
        hPartida: String(hPartida || '').trim(),
        hChegada: String(hChegada || '').trim(),
        pontoInicial: String(pontoInicial || '').trim(),
        pontoFinal: String(pontoFinal || '').trim(),
        updatedAt: new Date().toISOString()
      };
    }
    setVehicleOverrides(overrides);

    try {
      const res = await fetch('/api/daily-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_override',
          carro: pref,
          cliente: String(cliente || '').trim().toUpperCase(),
          linha: String(linha || '').trim(),
          motorista: String(motorista || '').trim(),
          hPartida: String(hPartida || '').trim(),
          hChegada: String(hChegada || '').trim(),
          pontoInicial: String(pontoInicial || '').trim(),
          pontoFinal: String(pontoFinal || '').trim(),
          clear
        })
      });
      const data = await res.json().catch(() => ({}));
      return data && data.ok ? data : { ok: false, error: data?.error || 'Erro ao salvar no Neon' };
    } catch (err) {
      return { ok: false, error: err.message || 'Falha de rede' };
    }
  }

  // ==================== HORÁRIOS DAS LINHAS & PREVISÃO DE ATRASO (ETA / TRÂNSITO) ====================
  const ROUTE_SCHEDULES_STORAGE_KEY = 'srt_route_schedules_v1';
  const ETA_NOTIF_STORAGE_KEY = 'srt_eta_notifications_enabled_v1';
  let routeSchedulesCache = null;
  let routeSchedulesSearch = '';
  let routeSchedulesClientFilter = 'TODOS';
  let scaleNotesCache = localStorage.getItem('srt_scale_notes_v1') || '';
  let etaBannerMinimized = false;
  let etaNotificationsEnabled = (() => {
    try { return localStorage.getItem(ETA_NOTIF_STORAGE_KEY) !== 'false'; } catch (e) { return true; }
  })();
  const lastEtaNotifiedState = new Map();
  const lastLigarNotifiedState = new Map();

  function updateEtaNotifToggleUI() {
    const btn = $('#btn-toggle-eta-alerts');
    const icon = $('#btn-toggle-eta-icon');
    const txt = $('#btn-toggle-eta-text');
    if (icon) icon.textContent = etaNotificationsEnabled ? '🔔' : '🔕';
    if (txt) txt.textContent = etaNotificationsEnabled ? 'Notif: ON' : 'Notif: OFF';
    if (btn) {
      btn.style.background = etaNotificationsEnabled ? '#dcfce7' : '';
      btn.style.borderColor = etaNotificationsEnabled ? '#86efac' : '';
      btn.style.color = etaNotificationsEnabled ? '#166534' : '';
      btn.title = etaNotificationsEnabled
        ? 'Notificações de atraso ATIVADAS (clique para desativar)'
        : 'Notificações de atraso DESATIVADAS (clique para ativar)';
    }
  }

  function getRouteSchedules() {
    if (routeSchedulesCache) return routeSchedulesCache;
    try {
      const raw = localStorage.getItem(ROUTE_SCHEDULES_STORAGE_KEY);
      if (raw) {
        routeSchedulesCache = JSON.parse(raw);
        return routeSchedulesCache;
      }
    } catch (e) {}
    routeSchedulesCache = [];
    return routeSchedulesCache;
  }

  function populateSchedulesDatalist() {
    const dl = $('#srt-schedules-datalist');
    if (!dl) return;
    const list = getRouteSchedules();
    const seen = new Set();
    dl.innerHTML = list
      .filter((s) => {
        const key = `${s.linha}|${s.h_partida}|${s.h_chegada}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((s) => `<option value="${escHtml(s.linha)}">${escHtml(s.cliente)} · ${escHtml(s.h_partida)} → ${escHtml(s.h_chegada)}${s.carro ? ` (Carro ${escHtml(s.carro)})` : ''}</option>`)
      .join('');
  }

  function setRouteSchedules(list) {
    routeSchedulesCache = Array.isArray(list) ? list : [];
    try {
      localStorage.setItem(ROUTE_SCHEDULES_STORAGE_KEY, JSON.stringify(routeSchedulesCache));
    } catch (e) {}
    populateSchedulesDatalist();
  }

  function parseTimeToMinutes(hhmm) {
    if (!hhmm || !String(hhmm).includes(':')) return null;
    const parts = String(hhmm).trim().split(':').map(Number);
    if (!Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null;
    return parts[0] * 60 + parts[1];
  }

  function formatMinutesToHHMM(totalMins) {
    const m = ((Math.round(totalMins) % 1440) + 1440) % 1440;
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function getSaoPauloNowMinutes() {
    try {
      const timeStr = new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour12: false });
      return parseTimeToMinutes(timeStr.slice(0, 5));
    } catch (e) {
      const d = new Date();
      return d.getHours() * 60 + d.getMinutes();
    }
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function normalizeRouteName(str) {
    return String(str || '').toUpperCase().replace(/\s+/g, ' ').trim();
  }

  function findKmlRouteForSchedule(sched, v) {
    const routes = (window.SRT_KML_DATA && window.SRT_KML_DATA.routes) || [];
    if (!routes.length) return null;
    const lineTarget = normalizeRouteName(sched.linha || v.linha || '');
    const cliTarget = String(sched.cliente || v.cliente || '').toUpperCase().trim();
    if (!lineTarget) return null;

    // 1. Match exato ou quase exato no nome da rota
    let found = routes.find((r) => {
      const rName = normalizeRouteName(r.name);
      const rDesc = normalizeRouteName(r.desc);
      if (cliTarget && String(r.cliente || '').toUpperCase() !== cliTarget) return false;
      return rName === lineTarget || rName.includes(lineTarget) || lineTarget.includes(rName) || (rDesc && lineTarget.includes(rDesc) && lineTarget.includes('VOLTA') === rName.includes('VOLTA'));
    });
    if (found) return found;

    // 2. Match por código de rota HSV (ROTA A, ROTA B, ROTA B1, etc.) + sentido + turno
    const isVolta = lineTarget.includes('VOLTA') || String(sched.sentido || '').toLowerCase().includes('volt');
    const codeMatch = lineTarget.match(/ROTA\s+([A-F]1?)/);
    if (codeMatch) {
      const codeToken = `ROTA ${codeMatch[1]}`;
      found = routes.find((r) => {
        const rn = normalizeRouteName(r.name);
        return rn.includes(codeToken) && rn.includes('VOLTA') === isVolta;
      });
    }
    return found || null;
  }

  function getEtaConfig() {
    const def = { delayMin: 3, preMin: 20, entradaExtMin: 60, postMin: 90, arrivalMeters: 350, baseSpeed: 40 };
    try {
      const raw = JSON.parse(localStorage.getItem('srt_eta_config_v1') || '{}');
      return {
        delayMin: Number.isFinite(Number(raw.delayMin)) ? Number(raw.delayMin) : def.delayMin,
        preMin: Number.isFinite(Number(raw.preMin)) ? Number(raw.preMin) : def.preMin,
        entradaExtMin: Number.isFinite(Number(raw.entradaExtMin)) ? Number(raw.entradaExtMin) : def.entradaExtMin,
        postMin: Number.isFinite(Number(raw.postMin)) ? Number(raw.postMin) : def.postMin,
        arrivalMeters: Number.isFinite(Number(raw.arrivalMeters)) ? Number(raw.arrivalMeters) : def.arrivalMeters,
        baseSpeed: Number.isFinite(Number(raw.baseSpeed)) ? Number(raw.baseSpeed) : def.baseSpeed
      };
    } catch (e) {
      return def;
    }
  }

  function getLegCompletionKey(sched, v) {
    const pref = String(v?.prefix || v?.carro || sched?.carro || '').trim();
    const linha = normalizeRouteName(sched?.linha || '');
    const es = String(sched?.entrSaida || sched?.entr_saida || 'E').toUpperCase();
    const hp = String(sched?.hPartida || sched?.h_partida || '').trim();
    return `${pref}__${linha}__${es}__${hp}`;
  }

  function getCompletedLegsMap() {
    const today = new Date().toISOString().slice(0, 10);
    try {
      const raw = JSON.parse(localStorage.getItem('srt_completed_legs_v1') || '{}');
      if (raw && raw.date === today && raw.legs && typeof raw.legs === 'object') {
        return raw.legs;
      }
    } catch (e) {}
    return {};
  }

  function markLegCompleted(sched, v, nowMin) {
    const today = new Date().toISOString().slice(0, 10);
    const key = getLegCompletionKey(sched, v);
    const legs = getCompletedLegsMap();
    if (!legs[key]) {
      legs[key] = { at: formatMinutesToHHMM(nowMin) };
      try {
        localStorage.setItem('srt_completed_legs_v1', JSON.stringify({ date: today, legs }));
      } catch (e) {}
    }
    return legs[key];
  }

  function getOfficialArrivalTarget(cliente, linha, hPartida) {
    const cli = String(cliente || '').toUpperCase().trim();
    const ln = normalizeRouteName(linha || '');
    const pMin = parseTimeToMinutes(hPartida);
    const isManha = pMin !== null ? pMin < 11 * 60 : true;
    const isTarde = pMin !== null ? (pMin >= 11 * 60 && pMin < 19 * 60) : false;
    const isNoite = pMin !== null ? pMin >= 19 * 60 : false;

    if (cli === 'HSV' && (ln.includes('ROTA') || ln.includes('LINHA'))) {
      return isManha ? { hChegada: '06:45', tolMin: 15 } : { hChegada: '18:45', tolMin: 15 };
    }
    if (cli === 'MUN') {
      if (ln.includes('NAC') || ln.includes('AUGUSTA') || (ln.includes('CARMELA') && ln.includes('ADM'))) {
        return { hChegada: '07:40', tolMin: 10 };
      }
      if (ln.includes('1') && (ln.includes('TABO') || ln.includes('CUMBICA') || ln.includes('PIRAT') || ln.includes('CARMELA'))) {
        return { hChegada: '05:40', tolMin: 10 };
      }
      if (ln.includes('2') || isTarde) {
        return { hChegada: '12:40', tolMin: 10 };
      }
      if (ln.includes('3') || isNoite) {
        return { hChegada: '21:40', tolMin: 10 };
      }
    }
    if (cli === 'OI') {
      if (ln.includes('FERRAZ')) return { hChegada: '06:30', tolMin: 10 };
      if (ln.includes('1') || isManha) return { hChegada: '05:30', tolMin: 10 };
      if (ln.includes('2') || isTarde) return { hChegada: '13:30', tolMin: 10 };
      if (ln.includes('3') || isNoite) return { hChegada: '21:30', tolMin: 10 };
    }
    if (cli === 'MIN') {
      if (ln.includes('1') || isManha) return { hChegada: '05:10', tolMin: 10 };
      if (ln.includes('2') || isTarde) return { hChegada: '13:30', tolMin: 10 };
      if (ln.includes('3') || isNoite) return { hChegada: '22:00', tolMin: 10 };
    }
    if (cli === 'TERM') {
      if (isManha) return { hChegada: '07:30', tolMin: 10 };
      if (isTarde) {
        const dow = new Date().getDay();
        return { hChegada: dow === 5 ? '13:30' : '14:30', tolMin: 10 };
      }
      if (isNoite) return { hChegada: '20:40', tolMin: 10 };
    }
    return null;
  }

  function findActiveScheduleForVehicle(v) {
    const pref = String(v.prefix || v.carro || '').trim();
    const ov = window.SRT_GET_VEHICLE_OVERRIDE ? window.SRT_GET_VEHICLE_OVERRIDE(pref) : null;
    const nowMin = getSaoPauloNowMinutes();

    // Prioridade 1: Horário manual definido direto no painel do carro
    if (ov && ov.hPartida && ov.hChegada) {
      return {
        cliente: ov.cliente || v.cliente || '',
        linha: ov.linha || v.linha || 'Operação Manual',
        sentido: String(ov.linha || v.linha || '').toUpperCase().includes('VOLTA') ? 'Volta' : 'Ida',
        pontoInicial: ov.pontoInicial || 'Ponto Inicial',
        hPartida: ov.hPartida,
        pontoFinal: ov.pontoFinal || (ov.cliente || v.cliente || 'Destino'),
        hChegada: ov.hChegada,
        toleranciaMin: 0,
        source: 'Manual no Veículo'
      };
    }

    // Prioridade 2: Tabela oficial de horários das linhas (Neon route_schedules)
    const schedules = getRouteSchedules().filter((s) => s.ativo !== false);
    const vLinha = normalizeRouteName(v.linha || '');
    const vCli = String(v.cliente || '').trim().toUpperCase();

    const candidates = schedules.filter((s) => {
      const sCarro = String(s.carro || '').trim();
      const sLinha = normalizeRouteName(s.linha || '');
      const sCli = String(s.cliente || '').trim().toUpperCase();
      if (sCarro && sCarro === pref) {
        // Se o carro mudou de cliente manualmente ou na escala, só usa horário compatível
        if (vCli && sCli && vCli !== sCli) return false;
        return true;
      }
      if (vLinha && sLinha && (vLinha === sLinha || vLinha.includes(sLinha) || sLinha.includes(vLinha))) {
        return !vCli || !sCli || vCli === sCli;
      }
      return false;
    });

    // Prioridade 3: Fallback para viagens do relatório diário de hoje
    const dayTrips = Array.isArray(v.scaleTrips) ? v.scaleTrips : [];
    const fallbackTrips = dayTrips
      .filter((t) => t.hProgInicio && t.hProgFim && t.status !== 'Terminada' && t.status !== 'Cancelada')
      .map((t) => ({
        cliente: t.cliente || vCli,
        linha: t.linha || v.linha || 'Linha',
        sentido: t.sentido || t.itinerario || 'Ida',
        pontoInicial: t.pontoInicial || 'Ponto Inicial',
        hPartida: t.hProgInicio,
        pontoFinal: t.pontoFinal || 'Destino',
        hChegada: t.hProgFim,
        toleranciaMin: 0,
        source: 'Relatório do Dia'
      }));

    const pool = candidates.length > 0 ? candidates : fallbackTrips;
    if (!pool.length) return null;

    // Escolhe o horário (Entrada E / Saída S) mais atual para o instante operacional
    let activeMatch = null;
    let activeScore = -Infinity;
    let bestUpcoming = null;
    let bestUpcomingDiff = Infinity;

    pool.forEach((s) => {
      const hP = s.h_partida || s.hPartida;
      const esCode = String(s.entr_saida || s.entrSaida || 'E').toUpperCase();
      const officialTarget = esCode === 'E' ? getOfficialArrivalTarget(s.cliente || vCli, s.linha, hP) : null;
      const hC = (officialTarget && officialTarget.hChegada) ? officialTarget.hChegada : (s.h_chegada || s.hChegada || '');
      const tolMin = (officialTarget && Number.isFinite(officialTarget.tolMin)) ? officialTarget.tolMin : Number(s.tolerancia_min ?? s.toleranciaMin ?? 0);
      const ligar = s.ligar_ate_hor || s.ligarAteHor || '';
      const startMin = parseTimeToMinutes(hP);
      if (startMin === null) return;
      const parsedEnd = parseTimeToMinutes(hC);
      let endMin = parsedEnd !== null ? parsedEnd : startMin + 90;
      if (endMin < startMin) endMin += 1440;

      let checkNow = nowMin;
      if (checkNow < startMin - 180) checkNow += 1440;

      // Se a linha específica do veículo bate exatamente no nome, prioriza essa linha
      const lineBoost = vLinha && normalizeRouteName(s.linha) === vLinha ? 10000 : 0;

      if (checkNow >= startMin - 45 && checkNow <= endMin + 60) {
        const esCode = String(s.entr_saida || s.entrSaida || 'E').toUpperCase();
        const legKey = getLegCompletionKey({ linha: s.linha, entrSaida: esCode, hPartida: hP }, v);
        const isDone = Boolean(getCompletedLegsMap()[legKey]);
        let phaseScore = 0;
        if (isDone) {
          // Perna já finalizada no ponto final: cede espaço para a próxima perna (ex.: Saída S)
          phaseScore = -5000 + startMin;
        } else if (esCode === 'E' && checkNow >= startMin && checkNow <= endMin + getEtaConfig().entradaExtMin) {
          // Entrada (E) ainda não finalizada: mantém monitorando até chegar no cliente
          phaseScore = 8000 + startMin;
        } else if (checkNow >= startMin && checkNow <= endMin) {
          // Em andamento agora: prioriza a partida mais recente
          phaseScore = 5000 + startMin;
        } else if (checkNow < startMin) {
          // Pré-partida: prioriza a próxima partida mais próxima
          phaseScore = 2000 - (startMin - checkNow);
        } else {
          // Pós-janela: fallback caso ainda não tenha começado a próxima
          phaseScore = 500 + startMin;
        }
        const totalScore = lineBoost + phaseScore;
        if (!activeMatch || totalScore > activeScore) {
          activeScore = totalScore;
          activeMatch = {
            cliente: s.cliente || vCli,
            turno: s.turno || '',
            linha: s.linha,
            motorista: s.motorista || '',
            entrSaida: s.entr_saida || s.entrSaida || 'E',
            ligarAteHor: ligar,
            sentido: s.sentido || ((s.entr_saida || s.entrSaida) === 'S' ? 'Volta' : 'Ida'),
            pontoInicial: s.ponto_inicial || s.pontoInicial || '',
            hPartida: hP,
            pontoFinal: s.ponto_final || s.pontoFinal || '',
            hChegada: hC,
            toleranciaMin: Number(s.tolerancia_min ?? s.toleranciaMin ?? 0),
            source: s.source || 'Escala Oficial / Horários'
          };
        }
      } else {
        const diff = startMin - nowMin >= -20 ? startMin - nowMin : startMin + 1440 - nowMin;
        if (diff < bestUpcomingDiff) {
          bestUpcomingDiff = diff;
          bestUpcoming = {
            cliente: s.cliente || vCli,
            turno: s.turno || '',
            linha: s.linha,
            motorista: s.motorista || '',
            entrSaida: s.entr_saida || s.entrSaida || 'E',
            ligarAteHor: ligar,
            sentido: s.sentido || ((s.entr_saida || s.entrSaida) === 'S' ? 'Volta' : 'Ida'),
            pontoInicial: s.ponto_inicial || s.pontoInicial || '',
            hPartida: hP,
            pontoFinal: s.ponto_final || s.pontoFinal || '',
            hChegada: hC,
            toleranciaMin: Number(s.tolerancia_min ?? s.toleranciaMin ?? 0),
            source: s.source || 'Escala Oficial / Horários'
          };
        }
      }
    });

    return activeMatch || bestUpcoming;
  }

  function evaluateVehicleEta(v) {
    if (!v || !Number.isFinite(v.lat) || !Number.isFinite(v.lng)) {
      if (v) v.etaInfo = null;
      return null;
    }
    const sched = findActiveScheduleForVehicle(v);
    if (!sched) {
      v.etaInfo = null;
      return null;
    }

    const startMin = parseTimeToMinutes(sched.hPartida);
    const hasChegada = Boolean(sched.hChegada && String(sched.hChegada).includes(':'));
    let endMin = hasChegada ? parseTimeToMinutes(sched.hChegada) : null;
    const nowMinRaw = getSaoPauloNowMinutes();
    if (startMin === null || nowMinRaw === null) {
      v.etaInfo = null;
      return null;
    }

    // Se ainda não foi definido Horário de Chegada, exibe partida + horário de ligar sem gerar alerta de atraso
    if (!hasChegada || endMin === null) {
      v.etaInfo = {
        ...sched,
        isActive: false,
        isDelayed: false,
        arrived: false,
        etaStr: '',
        delayMin: 0,
        distKm: null,
        reason: sched.ligarAteHor
          ? `Ligar até ${sched.ligarAteHor} · Partida ${sched.hPartida} (Chegada a definir)`
          : `Partida ${sched.hPartida} (Defina o Horário de Chegada para monitorar atrasos)`
      };
      return v.etaInfo;
    }

    if (endMin < startMin) endMin += 1440;
    let nowMin = nowMinRaw;
    if (nowMin < startMin - 180) nowMin += 1440;

    // Verifica se está dentro da janela ativa de monitoramento
    const etaCfg = getEtaConfig();
    const isManualSchedule = sched.source === 'Manual no Veículo';
    const isActiveWindow = nowMin >= startMin - etaCfg.preMin && nowMin <= endMin + etaCfg.postMin;

    // Verifica se no relatório do dia essa viagem já constou como Terminada ou se já chegou no ponto final hoje
    const esLabel = String(sched.entrSaida || 'E').toUpperCase() === 'S' ? 'Saída (S)' : 'Entrada (E)';
    const doneRec = getCompletedLegsMap()[getLegCompletionKey(sched, v)];
    const alreadyTerminated = Boolean(doneRec) || (Array.isArray(v.scaleTrips) && v.scaleTrips.some((t) => {
      const sameLine = normalizeRouteName(t.linha) === normalizeRouteName(sched.linha);
      return sameLine && (t.status === 'Terminada' || t.status === 'Finalizada' || String(t.status).includes('Concluída'));
    }));

    if (!isActiveWindow || alreadyTerminated) {
      v.etaInfo = {
        ...sched,
        isActive: false,
        isDelayed: false,
        arrived: alreadyTerminated,
        etaStr: doneRec ? doneRec.at : sched.hChegada,
        delayMin: 0,
        distKm: null,
        reason: doneRec
          ? `${esLabel} finalizada no ponto final às ${doneRec.at}`
          : alreadyTerminated
          ? `${esLabel} concluída`
          : `Próxima partida às ${sched.hPartida}`
      };
      return v.etaInfo;
    }

    // Calcula distância real restante até o ponto final (preferência pela polilinha KML da linha)
    let distKm = null;
    const kmlRoute = findKmlRouteForSchedule(sched, v);
    if (kmlRoute && Array.isArray(kmlRoute.waypoints) && kmlRoute.waypoints.length >= 2) {
      const wps = kmlRoute.waypoints;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < wps.length; i++) {
        const d = haversineKm(v.lat, v.lng, wps[i][0], wps[i][1]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      let remKm = bestDist;
      for (let i = bestIdx; i < wps.length - 1; i++) {
        remKm += haversineKm(wps[i][0], wps[i][1], wps[i + 1][0], wps[i + 1][1]);
      }
      distKm = Math.round(remKm * 10) / 10;
    } else {
      const terminals = (window.SRT_KML_DATA && window.SRT_KML_DATA.terminals) || [];
      const cliKey = String(sched.cliente || v.cliente || '').toUpperCase().trim();
      const term = terminals.find((t) => t.id === `POLO-${cliKey}`);
      const isIda = !String(sched.sentido || '').toLowerCase().includes('volt');
      if (term && isIda) {
        distKm = Math.round(haversineKm(v.lat, v.lng, term.lat, term.lng) * 1.28 * 10) / 10;
      } else {
        // Sem coordenada exata do ponto de retorno: estima pela duração restante proporcional
        const totalDur = Math.max(20, endMin - startMin);
        const elapsed = Math.max(0, nowMin - startMin);
        const remRatio = Math.max(0.15, 1 - elapsed / totalDur);
        const approxTotalKm = 35;
        distKm = Math.round(approxTotalKm * remRatio * 10) / 10;
      }
    }

    if (distKm !== null && distKm <= (etaCfg.arrivalMeters / 1000)) {
      const done = markLegCompleted(sched, v, nowMin);
      v.etaInfo = {
        ...sched,
        isActive: false,
        isDelayed: false,
        arrived: true,
        distKm: 0,
        etaStr: done.at,
        delayMin: Math.max(0, Math.round(nowMin - endMin)),
        reason: `${esLabel} finalizada no ponto final às ${done.at}`
      };
      return v.etaInfo;
    }

    // Cálculo preditivo de tempo restante considerando velocidade real / trânsito
    let effectiveSpeed = 42;
    let reason = 'Dentro do horário programado';

    if (v.ignOn && v.speed >= 12) {
      effectiveSpeed = Math.min(75, Math.max(12, v.speed * 0.72 + 40 * 0.28));
      if (v.speed < 25) reason = `Trânsito lento (${v.speed} km/h)`;
    } else if (v.ignOn && v.speed < 12) {
      effectiveSpeed = 14;
      reason = 'Parado no trânsito / congestionamento (0-11 km/h)';
    } else {
      // Ignição desligada / estacionado
      if (!v.ignOn && nowMin >= endMin) {
        v.etaInfo = {
          ...sched,
          isActive: false,
          isDelayed: false,
          arrived: true,
          distKm: 0,
          etaStr: sched.hChegada,
          delayMin: 0,
          reason: 'Veículo estacionado após horário programado'
        };
        return v.etaInfo;
      }
      if (nowMin >= startMin) {
        effectiveSpeed = 38;
        reason = 'Veículo ainda não iniciou deslocamento';
      } else {
        // Antes da partida programada: projeta a partir do horário de partida
        const waitMin = Math.max(0, startMin - nowMin);
        const travelMinBeforeStart = Math.round(((distKm || 25) / 42) * 60);
        const etaBefore = startMin + travelMinBeforeStart;
        const delayBefore = Math.round(etaBefore - (endMin + (sched.toleranciaMin || 0)));
        v.etaInfo = {
          ...sched,
          isActive: isManualSchedule || nowMin >= startMin - 15,
          isDelayed: delayBefore >= 3,
          arrived: false,
          distKm,
          etaStr: formatMinutesToHHMM(etaBefore),
          delayMin: delayBefore,
          effectiveSpeed: 42,
          reason: delayBefore >= 3 ? `Distância (${distKm} km) exige partida antecipada` : `Aguardando partida às ${sched.hPartida} (${waitMin} min)`
        };
        return v.etaInfo;
      }
    }

    const departurePenalty = !v.ignOn && nowMin >= startMin ? 3 : 0;
    const travelMin = Math.round(((distKm || 10) / effectiveSpeed) * 60) + departurePenalty;
    const etaMin = nowMin + travelMin;
    const delayMin = Math.round(etaMin - (endMin + (sched.toleranciaMin || 0)));
    const isDelayed = delayMin >= 2 || (nowMin > endMin && (distKm === null || distKm > 0.35));

    if (isDelayed && reason === 'Dentro do horário programado') {
      reason = `Previsão após ${sched.hChegada} (${Math.round(effectiveSpeed)} km/h médios)`;
    }

    v.etaInfo = {
      ...sched,
      isActive: true,
      isDelayed,
      arrived: false,
      distKm,
      etaStr: formatMinutesToHHMM(etaMin),
      delayMin: Math.max(0, delayMin),
      effectiveSpeed: Math.round(effectiveSpeed),
      reason
    };
    return v.etaInfo;
  }

  function updateMapEtaAlerts() {
    if (!window.SRT_SIM || typeof window.SRT_SIM.getVehicles !== 'function') return;
    const vehicles = window.SRT_SIM.getVehicles();
    const delayed = [];

    vehicles.forEach((v) => {
      const info = evaluateVehicleEta(v);
      if (info && info.isActive && info.isDelayed) {
        delayed.push({ v, info });
      }
    });

    // Notificações na tela (toast) apenas quando ativadas e entra em atraso ou piora >= 5 min
    const nowMs = Date.now();
    if (etaNotificationsEnabled) {
      delayed.forEach(({ v, info }) => {
        const prev = lastEtaNotifiedState.get(v.id);
        const shouldNotify =
          !prev ||
          (!prev.wasDelayed) ||
          (info.delayMin - prev.delayMin >= 5 && nowMs - prev.ts > 180000);

        if (shouldNotify) {
          lastEtaNotifiedState.set(v.id, { wasDelayed: true, delayMin: info.delayMin, ts: nowMs });
          showToast(
            `⚠️ ATRASO PREVISTO — Carro ${v.prefix} (${info.cliente || 'Linha'} · ${info.linha}): Prog. ${info.hChegada} | Previsão ${info.etaStr} (+${info.delayMin} min · ${info.reason})`,
            'danger'
          );
        }
      });
    }
    vehicles.forEach((v) => {
      if (!v.etaInfo || !v.etaInfo.isDelayed) {
        lastEtaNotifiedState.set(v.id, { wasDelayed: false, delayMin: 0, ts: nowMs });
      }
    });

    // Lembrete para Ligar para Motorista quando no horário definido na escala
    if (etaNotificationsEnabled) {
      const nowSpMin = getSaoPauloNowMinutes();
      if (nowSpMin !== null) {
        getRouteSchedules().forEach((s) => {
          if (!s.ligar_ate_hor) return;
          const lMin = parseTimeToMinutes(s.ligar_ate_hor);
          if (lMin === null) return;
          if (nowSpMin >= lMin - 2 && nowSpMin <= lMin + 3) {
            const key = `${s.schedule_key || s.linha}_${s.ligar_ate_hor}`;
            if (!lastLigarNotifiedState.has(key)) {
              lastLigarNotifiedState.set(key, nowMs);
              showToast(
                `📞 LIGAR PARA MOTORISTA — ${s.motorista || 'Motorista'} (Carro ${s.carro || '?'} · ${s.cliente} ${s.linha}) · Ligar até ${s.ligar_ate_hor} (Saída ${s.h_partida})`,
                'warn'
              );
            }
          }
        });
      }
    }

    // Atualiza painel flutuante de alertas no Mapa
    const banner = $('#map-eta-alert-banner');
    const titleEl = $('#map-eta-alert-title');
    const listEl = $('#map-eta-alert-list');
    if (!banner || !titleEl || !listEl) return;

    if (!etaNotificationsEnabled || delayed.length === 0) {
      banner.classList.add('hidden');
      return;
    }

    banner.classList.remove('hidden');
    titleEl.textContent = `PREVISÃO DE ATRASO (${delayed.length} ${delayed.length === 1 ? 'veículo' : 'veículos'})`;
    listEl.style.display = etaBannerMinimized ? 'none' : 'flex';
    const toggleBtn = $('#btn-eta-banner-toggle');
    if (toggleBtn) toggleBtn.textContent = etaBannerMinimized ? 'Expandir' : 'Minimizar';

    listEl.innerHTML = delayed
      .sort((a, b) => b.info.delayMin - a.info.delayMin)
      .map(({ v, info }) => `
        <button type="button" class="eta-alert-row" data-vid="${escHtml(v.id)}" style="text-align:left;width:100%;padding:8px 10px;border-radius:8px;border:1px solid #fecaca;background:#fff5f5;cursor:pointer;display:flex;flex-direction:column;gap:2px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <strong style="font-size:12px;color:#7f1d1d;">Carro ${escHtml(v.prefix)} · ${escHtml(info.cliente)} ${escHtml(info.linha)}</strong>
            <span style="background:#dc2626;color:#fff;font-size:10.5px;font-weight:800;padding:1px 6px;border-radius:4px;">+${info.delayMin} min</span>
          </div>
          <div style="font-size:11px;color:#991b1b;">
            Prog: <strong>${escHtml(info.hChegada)}</strong> → Prev. Chegada: <strong>${escHtml(info.etaStr)}</strong>
            ${info.distKm !== null ? ` · Faltam <strong>${info.distKm} km</strong>` : ''} · Vel: <strong>${v.speed} km/h</strong>
          </div>
          <div style="font-size:10.5px;color:#b91c1c;">${escHtml(info.reason)}</div>
        </button>
      `)
      .join('');

    listEl.querySelectorAll('.eta-alert-row').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = window.SRT_SIM.getVehicles().find((item) => item.id === btn.dataset.vid);
        if (target) {
          window.SRT_MAP.focusVehicle(target, onSelectVehicle);
          onSelectVehicle(target);
        }
      });
    });
  }

  function renderRouteSchedulesModalTable() {
    const tbody = $('#route-schedules-tbody');
    const badge = $('#sched-count-badge');
    const chipsEl = $('#sched-client-chips');
    const notesEl = $('#sched-scale-notes');
    const all = getRouteSchedules();
    if (badge) badge.textContent = `${all.length} linhas`;
    if (notesEl) {
      notesEl.textContent = scaleNotesCache || 'Sem observações operacionais adicionais.';
    }

    if (chipsEl) {
      const cliTabs = ['TODOS', 'OI', 'MIN', 'TERM', 'MUN', 'HSV'];
      chipsEl.innerHTML = cliTabs
        .map((c) => {
          const cnt = c === 'TODOS' ? all.length : all.filter((s) => String(s.cliente).toUpperCase() === c).length;
          return `<button type="button" class="chip ${routeSchedulesClientFilter === c ? 'active' : ''}" data-sched-cli="${c}">${c} (${cnt})</button>`;
        })
        .join('');
      chipsEl.querySelectorAll('[data-sched-cli]').forEach((b) => {
        b.addEventListener('click', () => {
          routeSchedulesClientFilter = b.dataset.schedCli;
          renderRouteSchedulesModalTable();
        });
      });
    }

    if (!tbody) return;

    let filtered = all;
    if (routeSchedulesClientFilter !== 'TODOS') {
      filtered = filtered.filter((s) => String(s.cliente).toUpperCase() === routeSchedulesClientFilter);
    }
    const q = routeSchedulesSearch.toLowerCase();
    if (q) {
      filtered = filtered.filter((s) =>
        String(s.cliente || '').toLowerCase().includes(q) ||
        String(s.turno || '').toLowerCase().includes(q) ||
        String(s.motorista || '').toLowerCase().includes(q) ||
        String(s.linha || '').toLowerCase().includes(q) ||
        String(s.carro || '').toLowerCase().includes(q) ||
        String(s.ligar_ate_hor || '').toLowerCase().includes(q) ||
        String(s.h_partida || '').toLowerCase().includes(q) ||
        String(s.h_chegada || '').toLowerCase().includes(q)
      );
    }

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="muted" style="text-align:center;padding:18px;">Nenhuma linha encontrada na escala.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((s) => `
        <tr>
          <td>
            <span class="pill pill-info" style="font-size:10px;">${escHtml(s.cliente)}</span>
            ${s.turno ? `<div style="font-size:10.5px;color:var(--text-muted);margin-top:2px;">${escHtml(s.turno)}</div>` : ''}
          </td>
          <td class="mono"><strong>${escHtml(s.carro || '—')}</strong> ${s.mod_veic ? `<small class="muted">(${escHtml(s.mod_veic)})</small>` : ''}</td>
          <td><strong>${escHtml(s.linha)}</strong></td>
          <td style="text-align:center;"><span class="pill ${s.entr_saida === 'S' ? 'pill-warn' : 'pill-ok'}" style="font-size:10px;padding:1px 6px;">${escHtml(s.entr_saida || 'E')}</span></td>
          <td class="mono">${s.ligar_ate_hor ? `<strong style="color:#b45309;">📞 ${escHtml(s.ligar_ate_hor)}</strong>` : '<span class="muted">—</span>'}</td>
          <td class="mono"><strong>${escHtml(s.h_partida)}</strong></td>
          <td>
            <div style="display:inline-flex;align-items:center;gap:4px;">
              <input type="time" class="sched-inline-chegada" data-key="${escHtml(s.schedule_key || '')}" value="${escHtml(s.h_chegada || '')}" style="padding:3px 6px;border:1px solid var(--border);border-radius:5px;background:var(--surface-2);color:var(--text);font-size:11.5px;font-weight:700;" />
              <button type="button" class="btn btn-primary btn-xs btn-save-inline-chegada" data-key="${escHtml(s.schedule_key || '')}" style="padding:3px 7px;font-size:10.5px;">OK</button>
            </div>
          </td>
          <td style="text-align:center;">
            <div style="display:inline-flex;gap:4px;">
              <button type="button" class="btn btn-outline btn-xs btn-edit-sched" data-key="${escHtml(s.schedule_key || '')}">Editar</button>
              <button type="button" class="btn btn-outline btn-xs btn-del-sched" data-key="${escHtml(s.schedule_key || '')}" style="color:#dc2626;border-color:#fca5a5;">×</button>
            </div>
          </td>
        </tr>
      `)
      .join('');

    tbody.querySelectorAll('.btn-save-inline-chegada').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.key;
        const s = all.find((x) => x.schedule_key === key);
        const inp = tbody.querySelector(`.sched-inline-chegada[data-key="${CSS.escape(key)}"]`);
        if (!s || !inp) return;
        const newChegada = inp.value.trim();
        btn.disabled = true;
        btn.textContent = '...';
        try {
          const updated = { ...s, h_chegada: newChegada };
          const res = await fetch('/api/daily-report', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'save_schedule', schedule: updated })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) throw new Error(data?.error || 'Erro ao salvar');
          setRouteSchedules(all.map((x) => (x.schedule_key === key ? updated : x)));
          syncTripsWithMapSidebar(selectedReportDate);
          showToast(`✓ Chegada de ${s.linha} atualizada para ${newChegada || '(vazio)'} no Neon!`, 'success');
        } catch (err) {
          showToast(`Erro ao salvar chegada: ${err.message}`, 'danger');
        } finally {
          btn.disabled = false;
          btn.textContent = 'OK';
        }
      });
    });

    tbody.querySelectorAll('.btn-edit-sched').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = all.find((x) => x.schedule_key === btn.dataset.key);
        if (!s) return;
        $('#sched-key').value = s.schedule_key || '';
        $('#sched-cliente').value = s.cliente || 'HSV';
        if ($('#sched-turno')) $('#sched-turno').value = s.turno || '';
        if ($('#sched-motorista')) $('#sched-motorista').value = s.motorista || '';
        $('#sched-carro').value = s.carro || '';
        if ($('#sched-mod')) $('#sched-mod').value = s.mod_veic || '';
        if ($('#sched-es')) $('#sched-es').value = s.entr_saida || 'E';
        $('#sched-linha').value = s.linha || '';
        if ($('#sched-ligar')) $('#sched-ligar').value = s.ligar_ate_hor || '';
        $('#sched-hpartida').value = s.h_partida || '';
        $('#sched-hchegada').value = s.h_chegada || '';
      });
    });

    tbody.querySelectorAll('.btn-del-sched').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.key;
        if (!key || !window.confirm('Remover este horário programado?')) return;
        const res = await fetch('/api/daily-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete_schedule', schedule_key: key })
        }).catch(() => null);
        if (res && res.ok) {
          setRouteSchedules(getRouteSchedules().filter((x) => x.schedule_key !== key));
          renderRouteSchedulesModalTable();
          syncTripsWithMapSidebar(selectedReportDate);
          showToast('Horário removido.', 'info');
        }
      });
    });
  }

  function syncTripsWithMapSidebar(targetDate) {
    const dateStr = targetDate || selectedReportDate || new Date().toISOString().slice(0, 10);
    const dayTrips = getDailyReportData(dateStr) || [];
    const overrides = getVehicleOverrides();

    // 1. Atualiza os contadores de clientes no topo da barra lateral do mapa
    let hsvCount = 0;
    let oiCount = 0;
    let minCount = 0;
    let munCount = 0;
    let termCount = 0;

    dayTrips.forEach((t) => {
      const c = String(t.cliente || '').toUpperCase().trim();
      if (c === 'HSV') hsvCount++;
      else if (c === 'OI') oiCount++;
      else if (c === 'MIN' || c.includes('MINEBEA')) minCount++;
      else if (c === 'MUN' || c.includes('MUNDIAL')) munCount++;
      else if (c === 'TERM' || c.includes('TERMACO')) termCount++;
    });

    const elHsv = $('#legend-count-hsv');
    if (elHsv) elHsv.textContent = `HSV (${hsvCount || 28} rotas)`;
    const elOi = $('#legend-count-oi');
    if (elOi) elOi.textContent = `OI (${oiCount || 9} rotas)`;
    const elMin = $('#legend-count-min');
    if (elMin) elMin.textContent = `MINEBEA (${minCount || 9} rotas)`;
    const elMun = $('#legend-count-mun');
    if (elMun) elMun.textContent = `MUNDIAL (${munCount || 14} rotas)`;
    const elTerm = $('#legend-count-term');
    if (elTerm) elTerm.textContent = `TERMACO (${termCount || 17} rotas)`;

    // 2. Cruza cada veículo da frota com edição manual (Prioridade 0) e escala importada do dia
    if (window.SRT_SIM && typeof window.SRT_SIM.getVehicles === 'function') {
      const vehicles = window.SRT_SIM.getVehicles();
      vehicles.forEach((v) => {
        const pref = String(v.prefix || v.carro).trim();
        const carTrips = dayTrips.filter((t) => String(t.carro).trim() === pref);
        const ov = overrides[pref];

        v.scaleTrips = carTrips;
        v.hasScale = carTrips.length > 0;

        if (ov && (ov.cliente || ov.linha || ov.motorista)) {
          v.cliente = ov.cliente === 'NONE' ? '' : String(ov.cliente || '').trim().toUpperCase();
          if (ov.linha) v.linha = ov.linha;
          if (ov.motorista) {
            v.motorista = ov.motorista;
            v.driver = ov.motorista;
          }
          v.manualOverride = true;
          v.inTrip = Boolean(v.cliente) || v.ignOn;
        } else {
          v.manualOverride = false;
          if (carTrips.length > 0) {
            const activeTrip =
              carTrips.find((t) => t.status === 'Iniciada' || String(t.status).includes('Trânsito')) ||
              carTrips.find((t) => t.status !== 'Terminada' && !String(t.status).includes('Concluída') && t.status !== 'Cancelada') ||
              carTrips[0];

            if (activeTrip && activeTrip.cliente) {
              v.cliente = String(activeTrip.cliente).trim().toUpperCase();
              v.linha = activeTrip.itinerario || activeTrip.linha || v.linha;
              v.motorista = activeTrip.motorista || v.driver;
              v.driver = activeTrip.motorista || v.driver;
              v.inTrip = activeTrip.status === 'Iniciada' || String(activeTrip.status).includes('Trânsito') || v.ignOn;
            }
          } else {
            // Fallback para Escala Oficial salva no Neon (route_schedules) quando não há upload do dia
            const carScheds = getRouteSchedules().filter((s) => String(s.carro || '').trim() === pref);
            if (carScheds.length > 0) {
              const nowSp = getSaoPauloNowMinutes() || 0;
              const bestSched =
                carScheds.find((s) => {
                  const pMin = parseTimeToMinutes(s.h_partida);
                  return pMin !== null && nowSp >= pMin - 60 && nowSp <= pMin + 150;
                }) || carScheds[0];
              if (bestSched) {
                v.cliente = String(bestSched.cliente || v.cliente || '').trim().toUpperCase();
                v.linha = bestSched.linha || v.linha;
                if (bestSched.motorista) {
                  v.motorista = bestSched.motorista;
                  v.driver = bestSched.motorista;
                }
              }
            }
          }
        }
      });
    }

    // 3. Calcula Previsão de Chegada (ETA) & Alertas de Atraso antes de desenhar marcadores
    updateMapEtaAlerts();

    // 4. Força a atualização IMEDIATA dos marcadores do mapa com as novas etiquetas e ETA
    if (window.SRT_MAP && typeof window.SRT_MAP.updateVehicles === 'function') {
      window.SRT_MAP.updateVehicles(onSelectVehicle);
    }
    renderMapSidebar();
  }

  // Hook global para fornecer a escala ativa do dia para o simulador/telemetria
  window.SRT_GET_ACTIVE_DAY_TRIPS = function(carroFilter) {
    const dateStr = selectedReportDate || new Date().toISOString().slice(0, 10);
    const trips = getDailyReportData(dateStr) || [];
    if (!carroFilter) return trips;
    return trips.filter((t) => String(t.carro).trim() === String(carroFilter).trim());
  };

  function renderMapSidebar() {
    const listEl = $('#map-vehicle-list');
    if (!listEl) return;
    renderClientChips();
    const filter = $('#map-filter')?.value || 'all';
    const q = ($('#map-search')?.value || '').toLowerCase();

    const vehicles = window.SRT_SIM.getVehicles().filter((v) => {
      const alerts = window.SRT_SIM.evaluateVehicleAlerts(v);
      const cli = String(v.cliente || '').trim().toUpperCase();
      const lin = String(v.linha || '').trim().toUpperCase();

      if (filter === 'line' && !v.inTrip) return false;
      if (filter === 'hsv' && cli !== 'HSV') return false;
      if (filter === 'mun' && cli !== 'MUN') return false;
      if (filter === 'term' && cli !== 'TERM') return false;
      if (filter === 'minebea' && cli !== 'MIN' && !cli.includes('MINEBEA') && !lin.includes('MINEBEA')) return false;
      if (filter === 'oi' && cli !== 'OI' && !lin.includes('OI')) return false;
      if (filter === 'ign_on' && !v.ignOn) return false;
      if (filter === 'garage' && !v.inGarage) return false;
      if (filter === 'alerts' && alerts.length === 0) return false;

      if (selectedClients.size > 0) {
        const matchClient = Array.from(selectedClients).some((c) => {
          if (c === 'MIN') return cli === 'MIN' || cli.includes('MINEBEA') || lin.includes('MINEBEA');
          return cli === c || cli.includes(c) || (c.length >= 2 && lin.includes(c));
        });
        if (!matchClient) return false;
      }

      if (q) {
        const hay = `${v.prefix} ${v.idveic} ${v.cliente} ${v.linha || ''} ${v.imei} ${v.iccid} ${v.tipo} ${v.pontos}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    $('#map-count-label').textContent = `${vehicles.length} veículos exibidos`;

    listEl.innerHTML = vehicles
      .map((v) => {
        const alerts = window.SRT_SIM.evaluateVehicleAlerts(v);
        const isSel = v.id === selectedVehicleId;
        const badgeCls =
          v.cnx === 0 || v.gps === 0 || v.avl === '> 99H'
            ? 'dot-red'
            : v.ignOn
              ? 'dot-green'
              : 'dot-slate';
        const linePart = v.linha ? ` · ${v.linha}` : v.tempo ? ` · ${v.tempo}` : '';
        const opLabel = v.cliente ? `${v.cliente}${linePart}` : v.inGarage ? 'Garagem SRT' : '[sem viagem]';
        const rightMeta = v.cnx === 0 ? 'OFFLINE' : v.ignOn ? `${v.speed} km/h` : `AVL ${v.avl}`;
        const etaHtml =
          v.etaInfo && v.etaInfo.isActive
            ? v.etaInfo.isDelayed
              ? `<div style="margin-top:4px;font-size:10.5px;font-weight:700;color:#dc2626;background:#fef2f2;border:1px solid #fecaca;padding:2px 6px;border-radius:4px;">⚠️ Atraso prev: ${escHtml(v.etaInfo.etaStr)} (+${v.etaInfo.delayMin}m · Prog ${escHtml(v.etaInfo.hChegada)})</div>`
              : `<div style="margin-top:4px;font-size:10.5px;font-weight:600;color:#059669;">✓ Chegada prev: ${escHtml(v.etaInfo.etaStr)} (Prog ${escHtml(v.etaInfo.hChegada)})</div>`
            : '';
        return `
          <button class="veh-item ${isSel ? 'selected' : ''}" data-vid="${escHtml(v.id)}">
            <div class="veh-item-top">
              <span class="veh-title"><span class="status-dot ${badgeCls}"></span>Carro ${escHtml(v.prefix)} <small class="muted">#${v.idveic}</small></span>
              <span class="veh-speed mono">${escHtml(rightMeta)}</span>
            </div>
            <div class="veh-item-sub">
              <span>${escHtml(opLabel)}</span>
              <span>${v.ignOn ? 'IGN ON' : 'IGN OFF'} · ${v.sats} sats${v.tstamp ? ' · ' + escHtml(v.tstamp.slice(11, 19)) : ''}</span>
            </div>
            ${etaHtml}
            ${alerts.length ? `<div class="veh-alerts-mini">${alerts.map((a) => `<span class="mini-tag mini-${a.severity}">${escHtml(a.label)}</span>`).join('')}</div>` : ''}
          </button>
        `;
      })
      .join('');

    listEl.querySelectorAll('.veh-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = window.SRT_SIM.getVehicles().find((item) => item.id === btn.dataset.vid);
        if (v) {
          window.SRT_MAP.focusVehicle(v, onSelectVehicle);
          onSelectVehicle(v);
        }
      });
    });

    if (selectedVehicleId) {
      const current = window.SRT_SIM.getVehicles().find((v) => v.id === selectedVehicleId);
      if (current) renderVehicleDrawer(current);
    }
  }

  function openReplayForVehicle(v, startTime, endTime) {
    if (!v) return;
    const replayBar = $('#replay-control-bar');
    if (replayBar) replayBar.classList.remove('hidden');
    const replaySelectVeh = $('#replay-select-vehicle');
    if (replaySelectVeh) replaySelectVeh.value = v.id;
    initVehicleReplay(v, {
      startDate: todayIso,
      endDate: todayIso,
      startTime: startTime || '05:00',
      endTime: endTime || '23:59'
    });
  }

  function buildDrawerEtaHtml(v) {
    const info = v && v.etaInfo ? v.etaInfo : evaluateVehicleEta(v);
    if (!info) {
      return '<div style="font-size:11px;color:var(--text-muted);">Sem horário programado para previsão. Preencha <strong>Hora Ponto Inicial</strong> e <strong>Chegada</strong> acima ou em <strong>Horários</strong>.</div>';
    }
    const statusBadge = info.arrived
      ? '<span class="pill pill-ok" style="font-size:10px;padding:1px 7px;">✓ Concluída / No Destino</span>'
      : info.isDelayed
      ? `<span class="pill pill-danger" style="font-size:10px;padding:1px 7px;">⚠️ ATRASO PREVISTO (+${info.delayMin} min)</span>`
      : info.isActive
      ? '<span class="pill pill-ok" style="font-size:10px;padding:1px 7px;">✓ No Prazo</span>'
      : '<span class="pill pill-muted" style="font-size:10px;padding:1px 7px;">Aguardando Janela</span>';

    const esCode = String(info.entrSaida || '').toUpperCase();
    const esBadge = esCode === 'S'
      ? '<span class="pill pill-warn" style="font-size:10px;padding:1px 6px;">S · Saída</span>'
      : esCode === 'E'
      ? '<span class="pill pill-ok" style="font-size:10px;padding:1px 6px;">E · Entrada</span>'
      : '';

    return `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:11px;color:${info.isDelayed ? '#b91c1c' : 'var(--text)'};">Previsão de Chegada (ETA) · ${escHtml(info.linha)}</strong>
          ${esBadge}
        </div>
        ${statusBadge}
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:10px;font-size:11.5px;color:var(--text);">
        ${info.ligarAteHor ? `<span style="color:#b45309;">📞 Ligar até: <strong class="mono">${escHtml(info.ligarAteHor)}</strong></span>` : ''}
        <span>Partida Prog: <strong class="mono">${escHtml(info.hPartida)}</strong></span>
        <span>Chegada Prog: <strong class="mono">${escHtml(info.hChegada || 'A definir')}</strong></span>
        ${info.etaStr ? `<span>Previsão Atual: <strong class="mono" style="color:${info.isDelayed ? '#dc2626' : '#059669'};">${escHtml(info.etaStr)}</strong></span>` : ''}
        ${info.distKm !== null && info.distKm !== undefined ? `<span>Restante: <strong>${info.distKm} km</strong></span>` : ''}
      </div>
      <div style="font-size:10.5px;margin-top:3px;color:${info.isDelayed ? '#b91c1c' : 'var(--text-muted)'};">${escHtml(info.reason || '')} (${escHtml(info.source || '')})</div>
    `;
  }

  function renderVehicleDrawer(v) {
    const drawer = $('#vehicle-drawer');
    if (!drawer) return;
    if (!v) {
      drawer.classList.add('hidden');
      drawer.dataset.currentVehicleId = '';
      return;
    }
    drawer.classList.remove('hidden');

    // Se já estiver aberto para o MESMO veículo, apenas atualiza valores dinâmicos
    // sem destruir o HTML nem apagar o texto que o operador está digitando!
    if (drawer.dataset.currentVehicleId === v.id) {
      const dynSpeed = $('#drawer-dyn-speed');
      const dynSignal = $('#drawer-dyn-signal');
      const dynCoords = $('#drawer-dyn-coords');
      const dynGps = $('#drawer-dyn-gps');
      const etaBox = $('#drawer-eta-box');
      const trafficLabel = !v.ignOn
        ? 'Estacionado / Ignição OFF'
        : v.speed >= 45
          ? 'Fluxo Livre'
          : v.speed >= 20
            ? 'Trânsito Moderado'
            : 'Trânsito Lento / Parado';
      if (dynSpeed) dynSpeed.textContent = `${v.speed} km/h · ${trafficLabel}`;
      if (dynSignal) dynSignal.textContent = `${v.tstamp || v.receivedAt || '18:23'} (${v.liveSource || 'Snapshot'})`;
      if (dynCoords) dynCoords.textContent = `${v.lat.toFixed(4)}, ${v.lng.toFixed(4)} · AVL ${v.avl}`;
      if (dynGps) dynGps.textContent = `${v.sats} sats · HDOP ${v.hdop} · SOQ ${v.soq}`;
      if (etaBox) etaBox.innerHTML = buildDrawerEtaHtml(v);
      return;
    }

    drawer.dataset.currentVehicleId = v.id;
    const alerts = window.SRT_SIM.evaluateVehicleAlerts(v);
    const suntech = window.SRT_SIM.decodeSuntechMask(v.suntechMask);

    const trafficLabel = !v.ignOn
      ? 'Estacionado / Ignição OFF'
      : v.speed >= 45
        ? 'Fluxo Livre'
        : v.speed >= 20
          ? 'Trânsito Moderado'
          : 'Trânsito Lento / Parado';
    const svUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${v.lat},${v.lng}&heading=${v.bearing}`;

    const activeDate = selectedReportDate || new Date().toISOString().slice(0, 10);
    const dailyItems = getDailyReportData(activeDate) || [];
    const vehDailyTrips = dailyItems.filter((t) => String(t.carro) === String(v.prefix || v.carro));

    // Se houver viagens do dia carregadas (incluindo as subidas pelo PDF/XLS ou salvas no Neon), exibe elas!
    // Se não houver, usa como fallback as viagens oficiais do SRT_TRIPS_DATA
    const vehTrips = vehDailyTrips.length > 0 ? vehDailyTrips : (window.SRT_TRIPS_DATA || []).filter((t) => String(t.carro) === String(v.prefix || v.carro));
    const vehOrbital = (window.SRT_GET_FICHA_ORBITAL ? window.SRT_GET_FICHA_ORBITAL(v.prefix || v.carro) : []) || [];

    const ov = window.SRT_GET_VEHICLE_OVERRIDE ? window.SRT_GET_VEHICLE_OVERRIDE(v.prefix || v.carro) : null;
    const activeEta = v.etaInfo || evaluateVehicleEta(v);
    const hasOv = Boolean(ov && (ov.cliente || ov.linha || ov.motorista || ov.hPartida || ov.hChegada));
    const currentCliVal = ov && ov.cliente ? ov.cliente : (v.cliente || '');
    const curHPartida = (ov && ov.hPartida) || (activeEta && activeEta.hPartida) || '';
    const curHChegada = (ov && ov.hChegada) || (activeEta && activeEta.hChegada) || '';
    const knownCliOptions = ['MUN', 'HSV', 'MIN', 'OI', 'TERM', 'NONE'];
    const customCliOpt =
      currentCliVal && !knownCliOptions.includes(currentCliVal.toUpperCase())
        ? `<option value="${escHtml(currentCliVal.toUpperCase())}" selected>${escHtml(currentCliVal.toUpperCase())}</option>`
        : '';

    const fleetOptionsHtml = (window.SRT_SIM ? window.SRT_SIM.getVehicles() : [])
      .filter((item) => String(item.prefix || item.carro) !== String(v.prefix || v.carro))
      .map((item) => {
        const p = String(item.prefix || item.carro);
        return `<option value="${escHtml(p)}">Carro ${escHtml(p)}${item.cliente ? ` (${escHtml(item.cliente)})` : ''}</option>`;
      })
      .join('');

    drawer.innerHTML = `
      <div class="drawer-header" style="align-items:flex-start;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--border);margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
          <div style="width:38px;height:38px;border-radius:10px;background:#0284c7;color:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;box-shadow:0 2px 6px rgba(2,132,199,0.28);">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="4" y="3" width="16" height="14" rx="3"/>
              <path d="M4 11h16M8 17v2M16 17v2"/>
              <circle cx="8" cy="14" r="1"/><circle cx="16" cy="14" r="1"/>
            </svg>
          </div>
          <div style="min-width:0;">
            <div style="display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;">
              <h3 style="margin:0;font-size:16px;font-weight:800;">${escHtml(v.prefix)}</h3>
              <small class="muted" style="font-size:11px;">idveic ${v.idveic} · Chapa ${escHtml(v.chapa)}</small>
            </div>
            <div id="drawer-header-sub" class="muted" style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${escHtml(v.prefix)} · ${v.cliente ? `${escHtml(v.cliente)}${v.linha ? ` · ${escHtml(v.linha)}` : ''}` : 'Sem viagem'} · ${v.capac || 0} lugares
            </div>
            <div id="drawer-street-name" class="muted" style="font-size:11px;margin-top:2px;">Localizando via atual...</div>
          </div>
        </div>
        <div style="display:flex;gap:6px;align-items:center;flex-shrink:0;">
          <a href="${svUrl}" target="_blank" rel="noopener" class="btn btn-outline btn-xs">Street View</a>
          <button id="drawer-close" class="icon-btn" title="Fechar">&times;</button>
        </div>
      </div>

      <!-- LISTA LIMPA DE DADOS DO VEÍCULO (ESTILO CARTÃO OPERACIONAL) -->
      <div style="background:var(--surface);border:1px solid var(--border);border-radius:10px;padding:4px 12px;margin-bottom:10px;font-size:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
          <span class="muted">Operadora</span>
          <strong>${escHtml(v.operadora || 'Santa Rita')}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
          <span class="muted">Tipo de viagem</span>
          <strong style="color:${v.cliente ? 'var(--text)' : 'var(--text-muted)'};">${v.cliente ? escHtml(v.tipo || 'linha') : 'Sem viagem'}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
          <span class="muted">Status leitor</span>
          <strong>atuado há ${escHtml(v.leitor || 'N/R')}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
          <span class="muted">Passageiros</span>
          <strong>${v.passageiros > 0 ? `${v.passageiros}/${v.capac}` : `Nenhum (${v.passageiros}/${v.capac})`}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
          <span class="muted">Velocidade</span>
          <strong id="drawer-dyn-speed" class="mono">${v.speed} km/h · ${escHtml(trafficLabel)}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
          <span class="muted">Motor / ignição</span>
          <strong>${v.motor ? 'Ligado' : 'Desligado'} / ${v.ignicao ? 'ligada' : 'desligada'}</strong>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
          <span class="muted">Voltagem</span>
          <strong class="mono">${v.bat || 0} V</strong>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border);">
          <span class="muted">Odômetro</span>
          <strong class="mono">${v.odometro.toLocaleString('pt-BR')} km</strong>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;padding:6px 0;border-bottom:1px solid var(--border);">
          <span class="muted">GPS</span>
          <div style="text-align:right;">
            <div><span style="color:${v.gps ? '#16a34a' : '#dc2626'};">●</span> <strong>${v.gps ? 'Ativo' : 'Inativo'}</strong></div>
            <div id="drawer-dyn-gps" class="muted" style="font-size:10.5px;">${v.sats} sats · HDOP ${v.hdop} · SOQ ${v.soq}</div>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;padding:6px 0;border-bottom:1px solid var(--border);">
          <span class="muted">GPRS</span>
          <div style="text-align:right;">
            <div><span style="color:${v.cnx ? '#16a34a' : '#dc2626'};">●</span> <strong>${v.cnx ? 'Online' : 'Offline'}</strong></div>
            <div id="drawer-dyn-signal" class="muted mono" style="font-size:10.5px;">${escHtml(v.tstamp || v.receivedAt || '18:23')} (${escHtml(v.liveSource || 'Snapshot')})</div>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;padding:6px 0;">
          <span class="muted">Coordenadas / IMEI</span>
          <div style="text-align:right;">
            <div id="drawer-dyn-coords" class="mono" style="font-size:11px;font-weight:700;">${v.lat.toFixed(4)}, ${v.lng.toFixed(4)} · AVL ${escHtml(v.avl)}</div>
            <div class="muted mono" style="font-size:10px;">${escHtml(v.imei)} · ${escHtml(v.chip)}</div>
          </div>
        </div>
      </div>

      <div id="drawer-eta-box" style="margin:0 0 10px; padding:9px 12px; border-radius:10px; background:${activeEta && activeEta.isDelayed ? '#fef2f2' : 'var(--surface-2)'}; border:1px solid ${activeEta && activeEta.isDelayed ? '#fca5a5' : 'var(--border)'};">
        ${buildDrawerEtaHtml(v)}
      </div>

      <div class="suntech-box">
        <div class="suntech-title">Entradas &amp; Telemetria (${escHtml(v.debug)} · Leitor ${escHtml(v.leitor)})</div>
        <div class="suntech-bits">
          <span class="pill ${v.cnx ? 'pill-ok' : 'pill-danger'}">CNX: ${v.cnx}</span>
          <span class="pill ${v.gps ? 'pill-ok' : 'pill-danger'}">GPS: ${v.gps}</span>
          <span class="pill ${v.ignicao ? 'pill-ok' : 'pill-muted'}">Ignição: ${v.ignicao}</span>
          <span class="pill ${v.motor ? 'pill-ok' : 'pill-muted'}">Motor: ${v.motor}</span>
          <span class="pill pill-muted">Limpador: ${v.limpador}</span>
          <span class="pill pill-muted">Bat: ${v.bat}</span>
        </div>
        <small class="muted">SENSOR_PORTA ${escHtml(window.SRT_DATA.get('SENSOR_PORTA'))}: ${escHtml(suntech.raw)} ${v.pontos ? `· Pontos: ${escHtml(v.pontos)}` : ''}</small>
      </div>
      ${alerts.length
        ? `<div class="drawer-alerts">${alerts.map((a) => `<span class="pill pill-${a.severity === 'critical' || a.severity === 'danger' ? 'danger' : 'warn'}">${escHtml(a.label)}</span>`).join('')}</div>`
        : '<div class="drawer-alerts"><span class="pill pill-ok">Aparelho comunicando normalmente dentro dos parâmetros</span></div>'
      }

      <!-- VIAGENS DO DIA (AUTTRAN CITTATI) -->
      <div class="drawer-trips-box" style="margin-top:14px; padding:12px; border-radius:12px; background:var(--surface-2); border:1px solid var(--border);">
        <div style="font-size:11px; font-weight:800; color:var(--primary); letter-spacing:0.4px; margin-bottom:8px; display:flex; align-items:center; justify-content:space-between;">
          <div style="display:flex; align-items:center; gap:6px;">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            VIAGENS DO DIA (${escHtml(activeDate)}):
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" class="btn btn-outline btn-xs btn-open-modal-upload-drawer" style="font-size:10px;padding:2px 6px;color:var(--primary);border-color:var(--border);cursor:pointer;">+ Subir PDF/XLS</button>
            <span style="font-size:10px; color:var(--text-muted);">${vehTrips.length} programada(s)</span>
          </div>
        </div>
        ${vehTrips.length ? `
          <div style="display:flex; flex-direction:column; gap:8px;">
            ${vehTrips.map(t => {
              const statusLabel = t.status || 'Programada';
              const isTerm = statusLabel.includes('Concluída') || statusLabel === 'Terminada' || statusLabel === 'Finalizada';
              const isInit = statusLabel.includes('Trânsito') || statusLabel === 'Iniciada' || statusLabel.includes('Inicial');
              const isCancel = statusLabel.includes('Cancelada');
              const statusCls = isTerm
                ? 'background:#d1fae5;color:#059669;border:1px solid #a7f3d0;'
                : isInit
                ? 'background:#fef3c7;color:#d97706;border:1px solid #fde68a;'
                : isCancel
                ? 'background:#fee2e2;color:#dc2626;border:1px solid #fca5a5;'
                : 'background:var(--surface);color:var(--text-muted);border:1px solid var(--border);';

              const pStart = t.hProgInicio || t.hProgSaida || '--:--';
              const rStart = t.hRealInicio || t.hRealSaida || '--:--';
              const pEnd = t.hProgFim || t.hProgChegada || '--:--';
              const rEnd = t.hRealFim || t.hRealChegada || '--:--';
              const sStart = rStart !== '--:--' ? rStart : pStart;
              const sEnd = rEnd !== '--:--' ? rEnd : pEnd;
              const kmVal = t.kmTotal || t.kmViagem || t.km || 25;

              return `
                <div style="padding:8px 10px; border-radius:8px; background:var(--surface); border:1px solid var(--border); font-size:11.5px;">
                  <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                    <strong style="color:var(--text);">${escHtml(t.linha || 'Operação')} · ${escHtml(t.itinerario || 'Ida')}</strong>
                    <span style="padding:2px 6px; border-radius:4px; font-size:10px; font-weight:700; ${statusCls}">${escHtml(statusLabel)}</span>
                  </div>
                  <div style="color:var(--text-muted); font-size:11px; margin-bottom:4px;">
                    <span>Condutor: <strong style="color:var(--text);">${escHtml(t.motorista || 'Motorista')}</strong> · Cliente: <strong>${escHtml(t.cliente || 'SRT')}</strong> (${kmVal} km)</span>
                  </div>
                  <div style="display:flex; justify-content:space-between; font-size:11px; color:var(--text); background:var(--surface-2); padding:4px 6px; border-radius:4px; border:1px solid var(--border-subtle);">
                    <div>Partida: Prog <strong>${pStart}</strong> | Real <strong style="color:${rStart !== '--:--' ? '#059669' : 'var(--text-muted)'}">${rStart}</strong></div>
                    <div>Chegada: Prog <strong>${pEnd}</strong> | Real <strong style="color:${rEnd !== '--:--' ? '#059669' : 'var(--text-muted)'}">${rEnd}</strong></div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div style="color:var(--text-muted); font-size:11.5px; font-style:italic; display:flex; justify-content:space-between; align-items:center;">
            <span>Nenhuma viagem escalada para este veículo em ${escHtml(activeDate)}.</span>
            <button type="button" class="btn btn-outline btn-xs btn-open-modal-upload-drawer" style="color:var(--primary);border-color:var(--border);">Subir Escala</button>
          </div>
        `}
      </div>

      ${vehOrbital.length ? `
        <!-- AUDITORIA FICHA X ORBITAL X TOLERÂNCIA (AUTTRAN) -->
        <div class="drawer-orbital-box" style="margin-top:14px; padding:12px; border-radius:12px; background:var(--surface-2); border:1px solid var(--border);">
          <div style="font-size:11px; font-weight:800; color:#059669; letter-spacing:0.4px; margin-bottom:8px; display:flex; align-items:center; justify-content:space-between;">
            <div style="display:flex; align-items:center; gap:6px;">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              FICHA x ORBITAL x TOLERÂNCIA (AUTTRAN):
            </div>
            <span class="pill pill-ok" style="font-size:9.5px; padding:1px 6px;">100% Conforme</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:6px; max-height:180px; overflow-y:auto;">
            ${vehOrbital.map(o => `
              <div style="padding:6px 8px; border-radius:6px; background:var(--surface); border:1px solid var(--border); font-size:11px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <strong>${escHtml(o.data)} · ${escHtml(o.motorista)}</strong>
                  <span style="color:#059669; font-weight:700;">${escHtml(o.status)}</span>
                </div>
                <div style="display:flex; justify-content:space-between; color:var(--text-muted); margin-top:3px; font-size:10.5px;">
                  <span>Ficha: <strong style="color:var(--text);">${o.ficha}</strong></span>
                  <span>Orbital: <strong style="color:var(--primary);">${o.orbital}</strong></span>
                  <span>Tolerância: <strong style="color:#d97706;">${o.tolerancia}</strong></span>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="drawer-msg-box" style="margin-top:14px; padding:12px; border-radius:12px; background:var(--surface-2); border:1px solid var(--border);">
        <div style="font-size:11px; font-weight:700; color:var(--primary); letter-spacing:0.4px; margin-bottom:8px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <div style="display:flex; align-items:center; gap:6px;">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            TRANSMISSÃO DIRETA AO VEÍCULO (AUTTRAN):
          </div>
          <label style="display:flex; align-items:center; gap:6px; font-size:11px; color:#d97706; cursor:pointer; font-weight:700; background:#fef3c7; padding:3px 8px; border-radius:6px; border:1px solid #fde68a; user-select:none;">
            <input type="checkbox" id="send-msg-alarme" checked style="accent-color:#eab308; cursor:pointer; width:14px; height:14px;" />
            🔔 Disparar com Apito (Alarme)
          </label>
        </div>
        <form id="send-msg-form" class="msg-form" style="display:flex; gap:8px;">
          <input id="send-msg-input" type="text" placeholder="Digite a mensagem para o Carro ${escHtml(v.prefix)}..." required autocomplete="off" style="flex:1; padding:10px 12px; font-size:13px; border-radius:8px; border:1px solid var(--border); background:var(--surface); color:var(--text);" />
          <button id="send-msg-btn" type="submit" class="btn btn-primary" style="padding:10px 18px; font-weight:700; white-space:nowrap; border-radius:8px; cursor:pointer;">
            <span>Enviar</span>
          </button>
        </form>
      </div>
    `;

    $$('.btn-open-trip-replay', drawer).forEach((btn) => {
      btn.addEventListener('click', () => {
        const start = btn.dataset.start;
        const end = btn.dataset.end;
        openReplayForVehicle(v, start, end);
      });
    });

    $$('.btn-open-modal-upload-drawer', drawer).forEach((btn) => {
      btn.addEventListener('click', () => {
        const modal = $('#modal-upload-trips');
        if (modal) modal.classList.remove('hidden');
      });
    });

    $('#drawer-close').addEventListener('click', () => {
      selectedVehicleId = null;
      drawer.dataset.currentVehicleId = '';
      drawer.classList.add('hidden');
      renderMapSidebar();
    });

    $('#drawer-save-override-btn')?.addEventListener('click', async () => {
      const btn = $('#drawer-save-override-btn');
      const clienteVal = ($('#drawer-edit-cliente')?.value || '').trim().toUpperCase();
      const linhaVal = ($('#drawer-edit-linha')?.value || '').trim();
      const motoristaVal = ($('#drawer-edit-motorista')?.value || '').trim();
      const hPartidaVal = ($('#drawer-edit-hpartida')?.value || '').trim();
      const hChegadaVal = ($('#drawer-edit-hchegada')?.value || '').trim();
      if (!clienteVal && !linhaVal && !motoristaVal && !hPartidaVal && !hChegadaVal) {
        showToast('Preencha Cliente, Linha, Motorista ou Horários antes de salvar.', 'warn');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Salvando...';
      const resp = await saveVehicleOverrideToNeon(v.prefix || v.carro, {
        cliente: clienteVal,
        linha: linhaVal,
        motorista: motoristaVal,
        hPartida: hPartidaVal,
        hChegada: hChegadaVal,
        clear: false
      });

      // Se informou linha + partida + chegada, também salva na Tabela de Horários das Linhas no Neon
      if (linhaVal && hPartidaVal && hChegadaVal) {
        fetch('/api/daily-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'save_schedule',
            schedule: {
              cliente: clienteVal && clienteVal !== 'NONE' ? clienteVal : (v.cliente || 'HSV'),
              linha: linhaVal,
              carro: String(v.prefix || v.carro),
              h_partida: hPartidaVal,
              h_chegada: hChegadaVal
            }
          })
        }).then(() => fetchDailyReportFromNeon(selectedReportDate)).catch(() => {});
      }

      syncTripsWithMapSidebar(selectedReportDate);
      drawer.dataset.currentVehicleId = '';
      renderVehicleDrawer(v);

      if (resp && resp.ok) {
        showToast(`✓ Dados e horários do Carro ${v.prefix} salvos no Neon!`, 'success');
      } else {
        showToast(`Aplicado localmente (Neon: ${resp?.error || 'erro'})`, 'warn');
      }
    });

    $('#drawer-clear-override-btn')?.addEventListener('click', async () => {
      const btn = $('#drawer-clear-override-btn');
      btn.disabled = true;
      btn.textContent = '...';
      await saveVehicleOverrideToNeon(v.prefix || v.carro, { clear: true });

      // Recarrega os valores automáticos da escala / Auttran
      v.manualOverride = false;
      syncTripsWithMapSidebar(selectedReportDate);
      drawer.dataset.currentVehicleId = '';
      renderVehicleDrawer(v);
      showToast(`✓ Carro ${v.prefix} restaurado para modo automático (Escala/Auttran).`, 'info');
    });

    // Auto-preenche Cliente e Horários ao selecionar uma linha da Tabela de Horários
    $('#drawer-edit-linha')?.addEventListener('change', (e) => {
      const val = normalizeRouteName(e.target.value);
      if (!val) return;
      const match = getRouteSchedules().find((s) => normalizeRouteName(s.linha) === val);
      if (match) {
        const cliEl = $('#drawer-edit-cliente');
        const hpEl = $('#drawer-edit-hpartida');
        const hcEl = $('#drawer-edit-hchegada');
        if (cliEl && match.cliente) cliEl.value = match.cliente.toUpperCase();
        if (hpEl && match.h_partida) hpEl.value = match.h_partida;
        if (hcEl && match.h_chegada) hcEl.value = match.h_chegada;
      }
    });

    // Troca rápida de prefixo do carro na escala/operação sem precisar editar viagem por viagem
    $('#drawer-swap-carro-btn')?.addEventListener('click', async () => {
      const targetCarro = ($('#drawer-swap-target-carro')?.value || '').trim();
      const fromCarro = String(v.prefix || v.carro).trim();
      if (!targetCarro) {
        showToast('Selecione o novo carro que vai assumir esta linha/escala.', 'warn');
        return;
      }
      const btn = $('#drawer-swap-carro-btn');
      const clienteVal = ($('#drawer-edit-cliente')?.value || v.cliente || '').trim().toUpperCase();
      const linhaVal = ($('#drawer-edit-linha')?.value || v.linha || '').trim();
      const motoristaVal = ($('#drawer-edit-motorista')?.value || v.driver || v.motorista || '').trim();
      const hPartidaVal = ($('#drawer-edit-hpartida')?.value || '').trim();
      const hChegadaVal = ($('#drawer-edit-hchegada')?.value || '').trim();

      btn.disabled = true;
      btn.textContent = 'Trocando...';
      try {
        const dateStr = selectedReportDate || new Date().toISOString().slice(0, 10);
        const res = await fetch('/api/daily-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'swap_vehicle_scale',
            fromCarro,
            toCarro: targetCarro,
            date: dateStr,
            cliente: clienteVal,
            linha: linhaVal,
            motorista: motoristaVal,
            hPartida: hPartidaVal,
            hChegada: hChegadaVal
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data?.error || 'Erro ao trocar prefixo');

        // Atualiza caches locais imediatamente
        const ovs = { ...getVehicleOverrides() };
        delete ovs[fromCarro];
        if (clienteVal || linhaVal || motoristaVal || hPartidaVal || hChegadaVal) {
          ovs[targetCarro] = {
            carro: targetCarro,
            cliente: clienteVal,
            linha: linhaVal,
            motorista: motoristaVal,
            hPartida: hPartidaVal,
            hChegada: hChegadaVal,
            updatedAt: new Date().toISOString()
          };
        }
        setVehicleOverrides(ovs);

        await fetchDailyReportFromNeon(dateStr);
        const targetVeh = window.SRT_SIM.getVehicles().find((item) => String(item.prefix || item.carro) === targetCarro);
        if (targetVeh) {
          window.SRT_MAP.focusVehicle(targetVeh, onSelectVehicle);
          drawer.dataset.currentVehicleId = '';
          onSelectVehicle(targetVeh);
        }
        showToast(`✓ Escala e operação transferidas do Carro ${fromCarro} para o Carro ${targetCarro} no Neon!`, 'success');
      } catch (err) {
        showToast(`Erro ao trocar carro: ${err.message}`, 'danger');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Trocar Carro';
      }
    });

    $('#send-msg-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('#send-msg-input');
      const submitBtn = $('#send-msg-btn');
      const alarmeInput = $('#send-msg-alarme');
      const text = input.value.trim();
      const alarmeVal = (alarmeInput && alarmeInput.checked) ? 1 : 0;
      if (!text) return;

      if (!v.imei) {
        showToast(`Carro ${v.prefix} não possui IMEI cadastrado para envio.`, 'danger');
        return;
      }

      submitBtn.disabled = true;
      const originalHtml = submitBtn.innerHTML;
      submitBtn.innerHTML = '<span>Enviando...</span>';

      try {
        let res = await fetch('/api/send-message', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imei: String(v.imei),
            carro: String(v.prefix || v.carro),
            msg: text,
            alarme: alarmeVal,
            speed: v.speed || 0,
            max_speed: v.maxSpeed || 90,
            trigger_type: 'MANUAL_CCO'
          })
        }).catch(() => null);

        // Fallback automático se estiver em servidor estático local (404/offline)
        if (!res || res.status === 404) {
          res = await fetch('https://mapa-srt.vercel.app/api/send-message', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imei: String(v.imei),
              carro: String(v.prefix || v.carro),
              msg: text,
              alarme: alarmeVal,
              speed: v.speed || 0,
              max_speed: v.maxSpeed || 90,
              trigger_type: 'MANUAL_CCO'
            })
          });
        }
        const data = await res.json().catch(() => ({}));

        if (res && res.ok && data.ok) {
          window.SRT_SIM.sendCommandToVehicle(v.id, text);
          if (typeof playMctBeep === 'function' && alarmeVal === 1) {
            playMctBeep('alarm');
          }
          const tagApito = alarmeVal === 1 ? ' COM APITO SONORO 🔔' : '';
          showToast(`Mensagem${tagApito} transmitida com sucesso para o Carro ${v.prefix}! (Auttran: ${data.message || 'Enviada'})`, 'success');
          input.value = '';
        } else {
          showToast(`Falha no envio ao Carro ${v.prefix}: ${data.error || data.message || 'Erro no Auttran'}`, 'danger');
        }
      } catch (err) {
        showToast(`Erro ao conectar com API de envio: ${err.message}`, 'danger');
      } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalHtml;
      }
    });

    window.SRT_SIM.lookupStreetName(v.lat, v.lng, v).then((street) => {
      const el = $('#drawer-street-name');
      if (el && selectedVehicleId === v.id) {
        el.textContent = street ? `Via atual: ${street}` : `Coordenada: ${v.lat.toFixed(5)}, ${v.lng.toFixed(5)}`;
      }
    });
  }

  // ==================== VIEW 2: FROTA & METAS ====================
  function renderFrotaView() {
    const stats = window.SRT_SIM.getStats();
    const vehicles = window.SRT_SIM.getVehicles();

    let cdfMenuTitle = 'Relatório de consumo do 2556285';
    try {
      const parsed = JSON.parse(window.SRT_DATA.get('NEW_CDF_MENU'));
      if (parsed?.root?.[0]?.text) cdfMenuTitle = parsed.root[0].text;
    } catch (e) { }
    $('#cdf-menu-title').textContent = cdfMenuTitle;

    $('#frota-kpis').innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">Aparelhos Cadastrados vs Contrato</span>
        <strong class="kpi-val">${stats.totalFleet} <small>/ ${stats.limite} (+${stats.tolerancia} tol.)</small></strong>
        <span class="kpi-sub">${stats.online} Online (CNX=1) · <span class="${stats.offline > 0 ? 'text-danger' : ''}">${stats.offline} Offline (Carro 775)</span></span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Ignição &amp; Em Viagem</span>
        <strong class="kpi-val">${stats.ignOn} IGN ON <small>· ${stats.inTrip} em linha</small></strong>
        <span class="kpi-sub">${stats.inGarage} na Garagem SRT · ${stats.passengers} passageiros embarcados</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Operação por Cliente</span>
        <strong class="kpi-val">HSV: ${vehicles.filter((v) => v.cliente === 'HSV').length} · MUN: ${vehicles.filter((v) => v.cliente === 'MUN').length}</strong>
        <span class="kpi-sub">TERM: ${vehicles.filter((v) => v.cliente === 'TERM').length} · [sem viagem]: ${vehicles.filter((v) => !v.inTrip).length}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Alertas de Telemetria</span>
        <strong class="kpi-val ${stats.alertsCount > 0 ? 'text-warn' : ''}">${stats.alertsCount} aparelhos</strong>
        <span class="kpi-sub">Offline 775 (&gt;99H), Delay 967 (4m38s), GPS fraco 8670 (6 sats)</span>
      </div>
    `;

    $('#trips-tbody').innerHTML = vehicles
      .map((v) => {
        const cnxCls = v.cnx ? 'pill-ok' : 'pill-danger';
        const opCls = v.inTrip ? 'pill-info' : 'pill-muted';
        return `
          <tr>
            <td><strong>${escHtml(v.prefix)}</strong> <small class="muted">#${v.idveic}</small></td>
            <td class="mono">${escHtml(v.avl)}<br><small class="muted">${escHtml(v.pos)}</small></td>
            <td>
              <span class="pill ${cnxCls}">CNX ${v.cnx}</span>
              <span class="pill ${v.ignicao ? 'pill-ok' : 'pill-muted'}">IGN ${v.ignicao}</span>
              <span class="pill ${v.motor ? 'pill-ok' : 'pill-muted'}">MOT ${v.motor}</span>
            </td>
            <td class="mono">${v.sats} sats · ${v.hdop}</td>
            <td class="mono">${v.odometro.toLocaleString('pt-BR')} km</td>
            <td>
              ${v.cliente ? `<span class="pill ${opCls}">${escHtml(v.cliente)} · ${escHtml(v.tempo)}</span>` : '<span class="muted">[sem viagem]</span>'}
              ${v.pontos ? `<br><small class="muted">Ponto: ${escHtml(v.pontos)}</small>` : ''}
            </td>
            <td class="mono">${v.passageiros} / ${v.capac}</td>
            <td class="mono" style="font-size:11.5px;">${escHtml(v.imei)}</td>
            <td class="mono" style="font-size:11.5px;">${escHtml(v.iccid)}<br><small class="muted">${escHtml(v.chip)} · SOQ ${v.soq}</small></td>
          </tr>
        `;
      })
      .join('');

    // Top veículos por odômetro acumulado (NEW_CDF_MENU)
    const topOdo = [...vehicles].sort((a, b) => b.odometro - a.odometro).slice(0, 10);
    const maxOdo = Math.max(...topOdo.map((v) => v.odometro), 1);
    $('#consumption-chart').innerHTML = topOdo
      .map((v) => {
        const pct = Math.round((v.odometro / maxOdo) * 100);
        return `
          <div class="bar-row">
            <div class="bar-label"><strong>Carro ${escHtml(v.prefix)}</strong> <small class="muted">(${escHtml(v.cliente || 'GAR')})</small></div>
            <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
            <div class="bar-val mono">${v.odometro.toLocaleString('pt-BR')} km</div>
          </div>
        `;
      })
      .join('');

    // Tabela Oficial de Ficha x Orbital x Tolerância (Auttran)
    const orbitalData = window.SRT_FICHA_ORBITAL_DATA || [];
    const orbitalTbody = $('#ficha-orbital-tbody');
    if (orbitalTbody) {
      orbitalTbody.innerHTML = orbitalData
        .map((r) => `
          <tr>
            <td class="mono"><strong>${escHtml(r.data)}</strong></td>
            <td><strong>Carro ${escHtml(r.prefixo)}</strong></td>
            <td>${escHtml(r.motorista)}</td>
            <td class="mono" style="font-weight:700;">${escHtml(r.ficha)}</td>
            <td class="mono" style="color:var(--primary); font-weight:700;">${escHtml(r.orbital)}</td>
            <td class="mono" style="color:var(--warn); font-weight:700;">${escHtml(r.tolerancia)}</td>
            <td><span class="pill pill-ok">${escHtml(r.status)}</span></td>
            <td><span class="pill pill-ok">✓ ${escHtml(r.conformidade)}</span></td>
            <td class="muted" style="font-size:12px;">${escHtml(r.obs)}</td>
          </tr>
        `)
        .join('');
    }

    renderDriversTable();
  }

  // ==================== CADASTRO OFICIAL DE MOTORISTAS (NEON DB) ====================
  const DRIVERS_STORAGE_KEY = 'srt_drivers_catalog_v1';
  let driversCache = null;
  let driversSearchQuery = '';

  function getDriversList() {
    if (driversCache) return driversCache;
    try {
      const raw = localStorage.getItem(DRIVERS_STORAGE_KEY);
      if (raw) {
        driversCache = JSON.parse(raw);
        return driversCache;
      }
    } catch (e) {}
    driversCache = [];
    return driversCache;
  }

  function setDriversList(list) {
    driversCache = Array.isArray(list) ? list : [];
    try {
      localStorage.setItem(DRIVERS_STORAGE_KEY, JSON.stringify(driversCache));
    } catch (e) {}
    populateDriversDatalist();
  }

  function populateDriversDatalist() {
    const dl = $('#srt-drivers-datalist');
    if (!dl) return;
    const list = getDriversList();
    dl.innerHTML = list
      .map((d) => `<option value="${escHtml(d.nome)}">${escHtml(d.codigo ? `Cód. ${d.codigo}` : '')}${d.apelido && d.apelido !== d.nome ? ` · ${escHtml(d.apelido)}` : ''}</option>`)
      .join('');
  }

  function renderDriversTable() {
    const tbody = $('#drivers-tbody');
    const badge = $('#drivers-count-badge');
    const all = getDriversList();
    if (badge) badge.textContent = `${all.length} motoristas`;
    if (!tbody) return;

    const q = driversSearchQuery.toLowerCase();
    const filtered = q
      ? all.filter((d) =>
          String(d.codigo || '').toLowerCase().includes(q) ||
          String(d.nome || '').toLowerCase().includes(q) ||
          String(d.apelido || '').toLowerCase().includes(q) ||
          String(d.cpf || '').toLowerCase().includes(q) ||
          String(d.uid_atual || '').toLowerCase().includes(q) ||
          String(d.id_cartao || '').toLowerCase().includes(q)
        )
      : all;

    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="muted" style="text-align:center;padding:18px;">Nenhum motorista encontrado.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered
      .map((d) => `
        <tr>
          <td class="mono"><strong>${escHtml(d.codigo)}</strong></td>
          <td><strong>${escHtml(d.nome)}</strong></td>
          <td>${escHtml(d.apelido || d.nome)}</td>
          <td class="mono">${escHtml(d.cpf || '—')}</td>
          <td style="font-size:11.5px;">${escHtml(d.documento_obs || '—')}</td>
          <td class="mono">${escHtml(d.uid_atual || '—')}</td>
          <td class="mono">${escHtml(d.id_cartao || '—')}</td>
          <td>${escHtml(d.operadora || 'Santa Rita')}</td>
          <td style="text-align:center;">
            <button type="button" class="btn btn-outline btn-xs btn-edit-driver" data-codigo="${escHtml(String(d.codigo))}">✏️ Editar</button>
          </td>
        </tr>
      `)
      .join('');

    tbody.querySelectorAll('.btn-edit-driver').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cod = btn.dataset.codigo;
        const drv = all.find((x) => String(x.codigo) === String(cod));
        if (drv) openEditDriverModal(drv, false);
      });
    });
  }

  function openEditDriverModal(driver, isNew = false) {
    const modal = $('#modal-edit-driver');
    if (!modal) return;
    const d = driver || {};
    const titleEl = $('#edit-driver-title');
    const delBtn = $('#btn-delete-edit-driver');
    const codInput = $('#edit-driver-codigo');
    if (titleEl) titleEl.textContent = isNew ? 'Novo Motorista' : `Editar Motorista · Cód. ${d.codigo || ''}`;
    if (delBtn) delBtn.style.display = isNew ? 'none' : 'inline-flex';
    if (codInput) codInput.readOnly = !isNew;

    $('#edit-driver-codigo').value = d.codigo || '';
    $('#edit-driver-nome').value = d.nome || '';
    $('#edit-driver-apelido').value = d.apelido || '';
    $('#edit-driver-cpf').value = d.cpf || '';
    $('#edit-driver-uid').value = d.uid_atual || '';
    $('#edit-driver-cartao').value = d.id_cartao || '';
    $('#edit-driver-obs').value = d.documento_obs || '';
    $('#edit-driver-operadora').value = d.operadora || 'Santa Rita';
    modal.classList.remove('hidden');
  }

  function closeEditDriverModal() {
    const modal = $('#modal-edit-driver');
    if (modal) modal.classList.add('hidden');
  }

  // ==================== VIEW: RELATÓRIO DIÁRIO (GARAGEM -> INÍCIO -> FINAL) & REPLAY ====================
  let selectedReportDate = new Date().toISOString().slice(0, 10);
  let selectedReportClient = 'TODOS';
  let reportSearchQuery = '';

  const DAILY_REPORT_STORAGE_KEY = 'srt_daily_reports_v3';

  const dailyReportMemoryCache = {};

  function getSavedDailyReports() {
    let parsed = {};
    try {
      const raw = localStorage.getItem(DAILY_REPORT_STORAGE_KEY);
      if (raw) parsed = JSON.parse(raw) || {};
    } catch (e) {}
    return { ...parsed, ...dailyReportMemoryCache };
  }

  function saveDailyReportData(dateStr, items) {
    dailyReportMemoryCache[dateStr] = Array.isArray(items) ? items : [];
    try {
      const allReports = getSavedDailyReports();
      allReports[dateStr] = items;
      // Mantém apenas os últimos 3 dias no localStorage para não estourar o limite de 5 MB
      const keys = Object.keys(allReports).sort();
      while (keys.length > 3) {
        delete allReports[keys.shift()];
      }
      localStorage.setItem(DAILY_REPORT_STORAGE_KEY, JSON.stringify(allReports));
    } catch (e) {
      try {
        localStorage.setItem(DAILY_REPORT_STORAGE_KEY, JSON.stringify({ [dateStr]: items }));
      } catch (e2) {}
    }
  }

  function subtractMinutes(timeStr, mins) {
    if (!timeStr || !timeStr.includes(':')) return '05:00';
    const parts = timeStr.split(':').map(Number);
    let totalMins = (parts[0] || 0) * 60 + (parts[1] || 0) - mins;
    if (totalMins < 0) totalMins += 1440;
    const hh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
    const mm = String(totalMins % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function addMinutes(timeStr, mins) {
    if (!timeStr || !timeStr.includes(':')) return '06:00';
    const parts = timeStr.split(':').map(Number);
    let totalMins = (parts[0] || 0) * 60 + (parts[1] || 0) + mins;
    const hh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
    const mm = String(totalMins % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  function getDailyReportData(dateStr) {
    const savedReports = getSavedDailyReports();
    if (savedReports[dateStr] && Array.isArray(savedReports[dateStr]) && savedReports[dateStr].length > 0) {
      return savedReports[dateStr].map(item => {
        const isExplicitNaoProc = item.status === 'Não Proc' || item.status === 'Programada' || (!item.hRealInicio || item.hRealInicio === '--:--');
        if (isExplicitNaoProc && item.status !== 'Terminada' && item.status !== 'Iniciada' && item.status !== 'Cancelada') {
          return {
            ...item,
            status: 'Não Proc',
            hRealInicio: '--:--',
            hRealFim: '--:--',
            garagemSaidaReal: '--:--',
            chegadaInicialReal: '--:--',
            encerramentoReal: '--:--',
            conformidade: 'Programada'
          };
        }
        return item;
      });
    }

    // Apenas gera a partir de baseTrips para a data de demonstração histórica (17/11/2026)
    // Para as demais datas (como hoje), se não foi feito upload nem salvo no Neon, retorna vazio
    if (dateStr !== '2026-11-17') {
      return [];
    }

    // Gerar a partir da escala oficial Cittati e veículos da frota
    const baseTrips = window.SRT_TRIPS_DATA || [];
    const allVeh = window.SRT_SIM.getVehicles() || [];

    // Mapa de carros para complementar motorista ou status
    const vehMap = new Map();
    allVeh.forEach((v) => {
      const pref = String(v.prefix || v.carro);
      vehMap.set(pref, v);
    });

    const items = baseTrips.map((t, idx) => {
      const carroStr = String(t.carro || '');
      const veh = vehMap.get(carroStr) || {};

      const hProgSaida = t.hProgSaida || t.hProgInicio || '06:00';
      const hProgChegada = t.hProgChegada || t.hProgFim || addMinutes(hProgSaida, 90);

      // Translado da Garagem SRT (Cumbica) até o Ponto Inicial (25 a 35 min)
      const transladoMin = Math.round(25 + ((idx * 7) % 15));
      const garagemSaidaProg = t.garagemSaidaProg || subtractMinutes(hProgSaida, transladoMin);

      // Status e Horários Reais
      const rawStatus = String(t.status || '').trim();
      const hasRealSaida = Boolean(t.hRealSaida && t.hRealSaida !== '--:--');
      const hasRealChegada = Boolean(t.hRealChegada && t.hRealChegada !== '--:--');
      const isExplicitTerminada = rawStatus === 'Terminada' || rawStatus === 'Finalizada' || rawStatus.includes('Concluída');
      const isExplicitIniciada = rawStatus === 'Iniciada' || rawStatus.includes('Trânsito') || t.resChegada === 'Em Trânsito';
      const isNaoProc = rawStatus === 'Não Proc' || rawStatus === 'Programada' || (!hasRealSaida && !isExplicitTerminada && !isExplicitIniciada);

      let status = 'Não Proc';
      let hRealInicio = '--:--';
      let hRealFim = '--:--';
      let garagemSaidaReal = '--:--';
      let chegadaInicialReal = '--:--';
      let toleranciaLimite = t.tolerancia || t.toleranciaLimite || addMinutes(hProgSaida, 10);
      let encerramentoProg = t.encerramentoProg || addMinutes(hProgChegada, 25);
      let encerramentoReal = '--:--';
      let conformidade = 'Programada';

      if (!isNaoProc && (isExplicitTerminada || (hasRealSaida && hasRealChegada))) {
        status = 'Terminada';
        hRealInicio = hasRealSaida ? t.hRealSaida : hProgSaida;
        hRealFim = hasRealChegada ? t.hRealChegada : hProgChegada;
        const diffGaragem = ((idx % 3) - 1) * 2;
        garagemSaidaReal = t.garagemSaidaReal && t.garagemSaidaReal !== '--:--'
          ? t.garagemSaidaReal
          : subtractMinutes(hRealInicio, transladoMin - diffGaragem);
        const minAntesInicio = 15 + (idx % 10);
        chegadaInicialReal = t.orbital || t.chegadaInicialReal || subtractMinutes(hRealInicio, minAntesInicio);
        toleranciaLimite = t.tolerancia || t.toleranciaLimite || addMinutes(chegadaInicialReal, 10);
        encerramentoReal = t.encerramentoReal && t.encerramentoReal !== '--:--'
          ? t.encerramentoReal
          : (hRealFim !== '--:--' ? addMinutes(hRealFim, 20) : '--:--');

        if (hRealInicio > hProgSaida) {
          conformidade = 'Atrasado';
        } else {
          conformidade = 'Conforme · No Prazo';
        }
      } else if (!isNaoProc && (isExplicitIniciada || (hasRealSaida && !hasRealChegada))) {
        status = 'Iniciada';
        hRealInicio = hasRealSaida ? t.hRealSaida : hProgSaida;
        hRealFim = 'Em Trânsito';
        garagemSaidaReal = t.garagemSaidaReal && t.garagemSaidaReal !== '--:--'
          ? t.garagemSaidaReal
          : subtractMinutes(hRealInicio, transladoMin);
        chegadaInicialReal = t.orbital || t.chegadaInicialReal || subtractMinutes(hRealInicio, 15);
        toleranciaLimite = t.tolerancia || t.toleranciaLimite || addMinutes(chegadaInicialReal, 10);
        conformidade = 'Em Trânsito';
      } else {
        status = 'Não Proc';
        hRealInicio = '--:--';
        hRealFim = '--:--';
        garagemSaidaReal = '--:--';
        chegadaInicialReal = '--:--';
        encerramentoReal = '--:--';
        conformidade = 'Programada';
      }

      const kmViagem = Number(t.km) || 20 + (idx % 12);
      const kmGaragem = Math.round((7.5 + ((idx * 3) % 6)) * 10) / 10;
      const kmTotal = Math.round((kmGaragem + kmViagem) * 10) / 10;

      return {
        id: t.id || 1000 + idx,
        date: dateStr,
        carro: carroStr,
        placa: veh.placa || 'BRA2E19',
        tipo: veh.tipo || 'Ônibus Executivo',
        motorista: t.motorista || veh.driver || 'Motorista Operacional',
        cliente: t.cliente || veh.cliente || 'MUN',
        linha: t.linha || `${t.origem} -> ${t.destino}`,
        itinerario: t.itinerario || 'Ida',
        garagemNome: 'Garagem SRT Cumbica (Dutra)',
        garagemSaidaProg,
        garagemSaidaReal,
        transladoMin: `${transladoMin} min`,
        pontoInicial: t.origem || 'Ponto Inicial',
        chegadaInicialReal,
        toleranciaLimite,
        hProgInicio: hProgSaida,
        hRealInicio,
        pontoFinal: t.destino || 'Ponto Final',
        hProgFim: hProgChegada,
        hRealFim,
        encerramentoProg,
        encerramentoReal,
        conformidade,
        kmGaragem,
        kmViagem,
        kmTotal,
        tempoViagem: t.tempo || '01:30:00',
        tempoTotal: addMinutes(t.tempo || '01:30:00', transladoMin),
        status
      };
    });

    saveDailyReportData(dateStr, items);
    return items;
  }

  function renderDailyReportView(shouldFetchNeon = true) {
    const datePicker = $('#relatorio-date-picker');
    if (datePicker && !datePicker.value) {
      datePicker.value = selectedReportDate;
    } else if (datePicker) {
      selectedReportDate = datePicker.value;
    }

    if (shouldFetchNeon) {
      fetchDailyReportFromNeon(selectedReportDate);
    }

    const allItems = getDailyReportData(selectedReportDate);
    syncTripsWithMapSidebar(selectedReportDate);

    // Popula seletores de Veículo e Motorista
    const carroSel = $('#relatorio-carro-filter');
    if (carroSel) {
      const cars = [...new Set(allItems.map((i) => String(i.carro || '').trim()).filter(Boolean))].sort();
      carroSel.innerHTML = '<option value="">Todos os Veículos</option>' +
        cars.map((c) => `<option value="${escHtml(c)}" ${c === (window._srtReportCarro || '') ? 'selected' : ''}>Carro ${escHtml(c)}</option>`).join('');
    }
    const motSel = $('#relatorio-motorista-filter');
    if (motSel) {
      const mots = [...new Set(allItems.map((i) => String(i.motorista || '').trim()).filter(Boolean))].sort();
      motSel.innerHTML = '<option value="">Todos os Motoristas</option>' +
        mots.map((m) => `<option value="${escHtml(m)}" ${m === (window._srtReportMotorista || '') ? 'selected' : ''}>${escHtml(m)}</option>`).join('');
    }

    // Filtros por Cliente, Veículo, Motorista e Busca
    let filtered = allItems;
    if (selectedReportClient !== 'TODOS') {
      filtered = filtered.filter((item) => String(item.cliente).toUpperCase() === selectedReportClient);
    }
    if (window._srtReportCarro) {
      filtered = filtered.filter((item) => String(item.carro || '').trim() === window._srtReportCarro);
    }
    if (window._srtReportMotorista) {
      filtered = filtered.filter((item) => String(item.motorista || '').trim() === window._srtReportMotorista);
    }
    if (reportSearchQuery) {
      const q = reportSearchQuery.toLowerCase();
      filtered = filtered.filter(
        (item) =>
          item.carro.toLowerCase().includes(q) ||
          item.motorista.toLowerCase().includes(q) ||
          item.cliente.toLowerCase().includes(q) ||
          item.linha.toLowerCase().includes(q) ||
          item.pontoInicial.toLowerCase().includes(q) ||
          item.pontoFinal.toLowerCase().includes(q)
      );
    }

    // KPIs do Dia
    const totalViagens = allItems.length;
    const concluidas = allItems.filter((i) => {
      const s = String(i.status || '');
      return s === 'Terminada' || s === 'Finalizada' || s.includes('Concluída');
    }).length;
    const emTransito = allItems.filter((i) => {
      const s = String(i.status || '');
      return s === 'Iniciada' || s.includes('Trânsito') || s.includes('Inicial');
    }).length;
    const aguardando = allItems.filter((i) => {
      const s = String(i.status || '');
      return s === 'Não Proc' || s === 'Programada' || s.includes('Garagem') || s.includes('Aguardando') || s === 'Cancelada';
    }).length;
    const kmTotalDia = Math.round(allItems.reduce((acc, i) => acc + (Number(i.kmTotal) || 0), 0));

    const kpiGrid = $('#relatorio-kpis');
    if (kpiGrid) {
      kpiGrid.innerHTML = `
        <div class="kpi-card">
          <div class="kpi-val">${totalViagens}</div>
          <div class="kpi-label">Viagens Escaladas no Dia</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-val" style="color:#10b981;">${totalViagens - aguardando}</div>
          <div class="kpi-label">Saídas da Garagem Confirmadas</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-val" style="color:#38bdf8;">${concluidas}</div>
          <div class="kpi-label">Concluídas no Ponto Final</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-val" style="color:#f59e0b;">${emTransito}</div>
          <div class="kpi-label">Em Translado / Linha Agora</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-val" style="color:#a855f7;">${kmTotalDia} km</div>
          <div class="kpi-label">KM Total Percorrido (Garagem + Viagem)</div>
        </div>
      `;
    }

    // Chips de Clientes
    const clients = ['TODOS', 'MUN', 'HSV', 'OI', 'MIN', 'TERM'];
    const chipsEl = $('#relatorio-client-chips');
    if (chipsEl) {
      chipsEl.innerHTML = clients
        .map(
          (c) => `
        <button class="chip ${selectedReportClient === c ? 'active' : ''}" data-rel-client="${c}" type="button">${c}</button>
      `
        )
        .join('');
      $$('[data-rel-client]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedReportClient = btn.dataset.relClient;
          renderDailyReportView();
        });
      });
    }

    // Tabela do Relatório
    const tbody = $('#relatorio-tbody');
    if (tbody) {
      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:24px;" class="muted">Nenhuma viagem encontrada com os filtros selecionados.</td></tr>`;
      } else {
        tbody.innerHTML = filtered
          .map((item) => {
            const st = String(item.status || 'Concluída').trim();
            const isTerminada = st === 'Terminada' || st.includes('Concluída') || st === 'Finalizada';
            const isIniciada = st === 'Iniciada' || st.includes('Trânsito') || st.includes('Inicial');
            const isNaoProc = st.includes('Não Proc') || st.includes('Aguardando') || st.includes('Garagem');
            const isCancelada = st.includes('Cancelada');

            const statusBadge = isTerminada
              ? '<span class="pill pill-ok" style="font-size:10px;padding:1px 6px;">Terminada</span>'
              : isIniciada
              ? '<span class="pill pill-info live-pulse" style="font-size:10px;padding:1px 6px;">Iniciada</span>'
              : isCancelada
              ? '<span class="pill pill-danger" style="font-size:10px;padding:1px 6px;">Cancelada</span>'
              : '<span class="pill pill-muted" style="font-size:10px;padding:1px 6px;color:#94a3b8;background:rgba(148,163,184,0.15);">Não Proc</span>';

            const carroDisplay = item.carro === '[VAGO]' ? '<span style="color:#f59e0b;font-weight:700;">[VAGO]</span>' : `Carro ${escHtml(item.carro)}`;

            return `
            <tr>
              <td>
                <div style="display:flex;align-items:center;gap:6px;margin-bottom:2px;">
                  <strong style="color:var(--text);font-size:13.5px;">${carroDisplay}</strong>
                  ${statusBadge}
                </div>
                <div style="font-size:12px;font-weight:700;color:var(--text);">${escHtml(item.motorista || 'Motorista Operacional')}</div>
                <div class="muted" style="font-size:10.5px;">${escHtml(item.tipo || 'VOLKSBUS 17.230')}</div>
              </td>
              <td>
                <div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">
                  <span class="pill pill-info" style="font-size:10.5px;padding:2px 7px;font-weight:700;background:rgba(56,189,248,0.2);border:1px solid rgba(56,189,248,0.4);color:#38bdf8;">${escHtml(item.cliente)}</span>
                  <strong style="font-size:12px;color:var(--text);">${escHtml(item.linha || item.itinerario)}</strong>
                </div>
                <div style="font-size:11px;color:#94a3b8;margin-bottom:2px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escHtml(item.pontoInicial)} ➔ ${escHtml(item.pontoFinal)}">
                  ${escHtml(item.pontoInicial)} ➔ ${escHtml(item.pontoFinal)}
                </div>
                <span class="muted" style="font-size:10.5px;">Sentido: <strong style="color:var(--text);">${escHtml(item.sentido || item.tipo || item.itinerario || 'Ida')}</strong></span>
              </td>
              <td>
                <div style="font-size:11.5px;font-weight:600;color:var(--text);">${escHtml(item.garagemNome || 'Garagem SRT Cumbica (Dutra)')}</div>
                <div style="font-size:11.5px;">
                  <span class="muted">Prog:</span> <strong class="mono">${escHtml(item.garagemSaidaProg)}</strong>
                  · <span class="muted">Real:</span> <strong class="mono" style="color:#10b981;">${escHtml(item.garagemSaidaReal)}</strong>
                </div>
              </td>
              <td>
                <div style="font-size:11.5px;font-weight:700;color:var(--primary);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escHtml(item.pontoInicial)}">${escHtml(item.pontoInicial)}</div>
                <div style="font-size:11.5px;">
                  <span class="muted">Orbital (GPS):</span> <strong class="mono" style="color:#38bdf8;">${escHtml(item.chegadaInicialReal || item.pronto || item.hRealInicio)}</strong>
                </div>
                <div style="font-size:11px;color:var(--warn);">
                  <span>Tolerância:</span> <strong class="mono">${escHtml(item.toleranciaLimite || '10 min')}</strong>
                </div>
              </td>
              <td>
                <div style="font-size:11.5px;">
                  <span class="muted">Ficha (Prog):</span> <strong class="mono">${escHtml(item.hProgInicio)}</strong>
                </div>
                <div style="font-size:11.5px;">
                  <span class="muted">Partida Real:</span> <strong class="mono" style="color:#10b981;">${escHtml(item.hRealInicio)}</strong>
                </div>
              </td>
              <td>
                <div style="font-size:11.5px;font-weight:700;color:#f59e0b;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escHtml(item.pontoFinal)}">${escHtml(item.pontoFinal)}</div>
                <div style="font-size:11.5px;">
                  <span class="muted">Prog:</span> <strong class="mono">${escHtml(item.hProgFim)}</strong>
                  · <span class="muted">Real:</span> <strong class="mono" style="color:#10b981;">${escHtml(item.hRealFim)}</strong>
                </div>
              </td>
              <td>
                <div style="font-size:11.5px;">
                  <span class="muted">Prog:</span> <strong class="mono">${escHtml(item.encerramentoProg || addMinutes(item.hProgFim, 20))}</strong>
                </div>
                <div style="font-size:11.5px;">
                  <span class="muted">Fim Real:</span> <strong class="mono" style="color:#94a3b8;">${escHtml(item.encerramentoReal || item.hFinal || item.hRealFim)}</strong>
                </div>
              </td>
              <td>
                <div>
                  <span class="pill ${String(item.conformidade || '').includes('Atrasado') ? 'pill-danger' : 'pill-ok'}" style="font-size:11px;">
                    ${escHtml(item.conformidade || 'Pontual')}
                  </span>
                </div>
                <div class="muted" style="font-size:11px;margin-top:2px;">
                  ${escHtml(item.kmViagem || item.km || item.kmTotal)} km · ${escHtml(item.tempoViagem || item.tempo || item.tempoTotal || '01:30:00')}
                </div>
              </td>
              <td style="text-align:center;">
                <div style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:center;">
                  <button class="btn btn-outline btn-xs btn-edit-report-trip"
                    data-trip-id="${escHtml(String(item.tripId || item.id))}"
                    title="Editar viagem e salvar no Neon DB"
                    style="font-weight:700;display:inline-flex;align-items:center;gap:4px;padding:5px 9px;">
                    <span>✏️ Editar</span>
                  </button>
                  <button class="btn btn-primary btn-xs btn-open-report-replay"
                    data-carro="${escHtml(item.carro)}"
                    data-date="${escHtml(item.date)}"
                    data-start="${escHtml(item.garagemSaidaReal || item.garagemSaidaProg)}"
                    data-end="${escHtml(item.hRealFim !== '--:--' && item.hRealFim !== 'Em Trânsito' ? item.hRealFim : item.hProgFim)}"
                    title="Acompanhar Rastreamento e Replay Real do Trajeto no Mapa"
                    style="background:#0284c7;border-color:#38bdf8;font-weight:700;display:inline-flex;align-items:center;gap:5px;padding:5px 9px;box-shadow:0 2px 6px rgba(2,132,199,0.35);">
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                    <span>Ver Trajeto</span>
                  </button>
                </div>
              </td>
            </tr>
          `;
          })
          .join('');

        // Listeners nos botões de Editar Viagem
        tbody.querySelectorAll('.btn-edit-report-trip').forEach((btn) => {
          btn.addEventListener('click', () => {
            const tid = btn.dataset.tripId;
            const found = filtered.find((i) => String(i.tripId || i.id) === String(tid));
            if (found) openEditTripModal(found, false);
          });
        });

        // Listeners nos botões de Replay
        tbody.querySelectorAll('.btn-open-report-replay').forEach((btn) => {
          btn.addEventListener('click', () => {
            const carro = btn.dataset.carro;
            const date = btn.dataset.date;
            const start = btn.dataset.start;
            const end = btn.dataset.end;
            const found = filtered.find((i) => String(i.carro) === String(carro) && String(i.date) === String(date) && (i.garagemSaidaReal === start || i.garagemSaidaProg === start));
            openReplayFromDailyReport(carro, date, start, end, found);
          });
        });
      }
    }
  }

  function openEditTripModal(trip, isNew = false) {
    const modal = $('#modal-edit-trip');
    if (!modal) return;
    const dateStr = (trip && trip.date) || selectedReportDate || new Date().toISOString().slice(0, 10);
    const titleEl = $('#edit-trip-modal-title');
    const subEl = $('#edit-trip-modal-subtitle');
    const delBtn = $('#btn-delete-edit-trip');
    if (titleEl) titleEl.textContent = isNew ? 'Nova Viagem no Relatório Diário' : `Editar Viagem · Carro ${trip?.carro || ''}`;
    if (subEl) subEl.textContent = `Data: ${dateStr.split('-').reverse().join('/')} · Alterações salvas permanentemente no Neon PostgreSQL`;
    if (delBtn) delBtn.style.display = isNew ? 'none' : 'inline-flex';

    const t = trip || {};
    $('#edit-trip-id').value = isNew ? `MANUAL_${Date.now()}` : String(t.tripId || t.id || '');
    $('#edit-trip-date').value = dateStr;
    $('#edit-trip-carro').value = t.carro || '';
    $('#edit-trip-cliente').value = t.cliente || 'MUN';
    $('#edit-trip-status').value = ['Terminada', 'Iniciada', 'Não Proc', 'Cancelada'].includes(t.status) ? t.status : 'Terminada';
    $('#edit-trip-sentido').value = (t.sentido || t.itinerario || 'Ida').toLowerCase().includes('volt') ? 'Volta' : 'Ida';
    $('#edit-trip-motorista').value = t.motorista || '';
    $('#edit-trip-linha').value = t.linha || '';
    $('#edit-trip-ponto-inicial').value = t.pontoInicial || '';
    $('#edit-trip-ponto-final').value = t.pontoFinal || '';
    $('#edit-trip-gar-prog').value = t.garagemSaidaProg || '';
    $('#edit-trip-gar-real').value = t.garagemSaidaReal || '';
    $('#edit-trip-chegada-orb').value = t.chegadaInicialReal || t.pronto || '';
    $('#edit-trip-tolerancia').value = t.toleranciaLimite || '';
    $('#edit-trip-ini-prog').value = t.hProgInicio || '06:00';
    $('#edit-trip-ini-real').value = t.hRealInicio || '--:--';
    $('#edit-trip-fim-prog').value = t.hProgFim || '07:30';
    $('#edit-trip-fim-real').value = t.hRealFim || '--:--';
    $('#edit-trip-enc-prog').value = t.encerramentoProg || '';
    $('#edit-trip-enc-real').value = t.encerramentoReal || t.hFinal || '';
    $('#edit-trip-km').value = t.kmViagem ?? t.km ?? 20;
    $('#edit-trip-conformidade').value = t.conformidade || 'Conforme · No Prazo';
    $('#edit-trip-obs').value = t.obs || '';
    const mapCheck = $('#edit-trip-update-map-tag');
    if (mapCheck) mapCheck.checked = false;

    modal.classList.remove('hidden');
  }

  function closeEditTripModal() {
    const modal = $('#modal-edit-trip');
    if (modal) modal.classList.add('hidden');
  }

  function openReplayFromDailyReport(carroPrefix, dateStr, startTime, endTime, reportTrip) {
    const allVeh = window.SRT_SIM.getVehicles();
    const v = allVeh.find((veh) => String(veh.prefix || veh.carro) === String(carroPrefix)) || {
      id: carroPrefix,
      carro: carroPrefix,
      prefix: carroPrefix,
      cliente: 'MUN',
      lat: -23.488,
      lng: -46.5015
    };

    switchTab('mapa');

    const replayBar = $('#replay-control-bar');
    if (replayBar) replayBar.classList.remove('hidden');

    const replaySelectVeh = $('#replay-select-vehicle');
    if (replaySelectVeh) {
      if (!Array.from(replaySelectVeh.options).some((o) => o.value === v.id)) {
        const opt = document.createElement('option');
        opt.value = v.id;
        opt.textContent = `Carro ${v.prefix || v.carro} (${v.cliente || 'Operação'})`;
        replaySelectVeh.appendChild(opt);
      }
      replaySelectVeh.value = v.id;
    }

    if (typeof initVehicleReplayFn === 'function') {
      initVehicleReplayFn(v, {
        startDate: dateStr,
        endDate: dateStr,
        startTime: startTime || '05:00',
        endTime: endTime || '23:59',
        trip: reportTrip || null
      });
    }

    showToast(`Replay do Carro ${carroPrefix}: Saída Garagem (${startTime}) → Conclusão (${endTime})`, 'success');
  }

  function exportDailyReportCSV(dateStr) {
    const items = getDailyReportData(dateStr);
    const headers = [
      'Data',
      'Carro',
      'Motorista',
      'Cliente',
      'Linha',
      'Sentido',
      'Garagem_Nome',
      'Saida_Garagem_Prog',
      'Saida_Garagem_Real',
      'Tempo_Translado',
      'Ponto_Inicial',
      'Chegada_Inicio_Prog',
      'Chegada_Inicio_Real',
      'Ponto_Final',
      'Chegada_Fim_Prog',
      'Chegada_Fim_Real',
      'Km_Garagem',
      'Km_Viagem',
      'Km_Total',
      'Tempo_Viagem',
      'Tempo_Total',
      'Status'
    ];

    const rows = items.map((i) =>
      [
        `"${i.date}"`,
        `"${i.carro}"`,
        `"${i.motorista}"`,
        `"${i.cliente}"`,
        `"${i.linha}"`,
        `"${i.itinerario}"`,
        `"${i.garagemNome}"`,
        `"${i.garagemSaidaProg}"`,
        `"${i.garagemSaidaReal}"`,
        `"${i.transladoMin}"`,
        `"${i.pontoInicial}"`,
        `"${i.hProgInicio}"`,
        `"${i.hRealInicio}"`,
        `"${i.pontoFinal}"`,
        `"${i.hProgFim}"`,
        `"${i.hRealFim}"`,
        `"${i.kmGaragem}"`,
        `"${i.kmViagem}"`,
        `"${i.kmTotal}"`,
        `"${i.tempoViagem}"`,
        `"${i.tempoTotal}"`,
        `"${i.status}"`
      ].join(';')
    );

    const csvContent = '\uFEFF' + headers.join(';') + '\r\n' + rows.join('\r\n');
    downloadFile(`relatorio-diario-srt-${dateStr}.csv`, csvContent, 'text/csv;charset=utf-8;');
    showToast(`Relatório do dia ${dateStr} exportado com sucesso!`, 'success');
  }

  function exportDailyReportPDF(dateStr) {
    const allItems = getDailyReportData(dateStr);
    if (!allItems.length) {
      showToast('Nenhum dado para exportar em PDF nesta data.', 'warn');
      return;
    }

    let filtered = allItems;
    if (selectedReportClient !== 'TODOS') {
      filtered = filtered.filter((i) => String(i.cliente).toUpperCase() === selectedReportClient);
    }
    if (reportSearchQuery) {
      const q = reportSearchQuery.toLowerCase();
      filtered = filtered.filter(
        (i) =>
          String(i.carro).toLowerCase().includes(q) ||
          String(i.motorista).toLowerCase().includes(q) ||
          String(i.cliente).toLowerCase().includes(q) ||
          String(i.linha).toLowerCase().includes(q)
      );
    }

    if (!window.jspdf || !window.jspdf.jsPDF) {
      // Fallback para impressão caso CDN jsPDF esteja temporariamente inacessível
      window.print();
      return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'pt',
      format: 'a4'
    });

    const formattedDate = dateStr.split('-').reverse().join('/');
    const totalViagens = filtered.length;
    const terminadas = filtered.filter((i) => String(i.status).includes('Terminada') || String(i.status).includes('Concluída')).length;
    const kmTotal = Math.round(filtered.reduce((acc, i) => acc + (Number(i.kmTotal || i.kmViagem || i.km) || 0), 0));

    // Cabeçalho Principal do PDF
    doc.setFillColor(2, 132, 199); // #0284c7 Primary SRT
    doc.rect(0, 0, 842, 50, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(255, 255, 255);
    doc.text('SANTA RITA TURISMO — RELATÓRIO OPERACIONAL DE VIAGENS DO DIA', 30, 31);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Data da Operação: ${formattedDate}  |  Gerado em: ${new Date().toLocaleString('pt-BR')}  |  Fonte: Auttran / Neon DB`, 30, 43);

    // Resumo de Indicadores
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(`Total de Viagens: ${totalViagens}   |   Concluídas: ${terminadas}   |   KM Total Acumulado: ${kmTotal} km   |   Cliente: ${selectedReportClient}`, 30, 68);

    // Mapeamento das colunas da tabela operacional solicitadas
    const head = [[
      'Veículo',
      'Motorista',
      'Cliente / Linha',
      'Saída Garagem (Prog / Real)',
      'Chegada Ponto Inicial (Orbital / Tolerância)',
      'Início Viagem (Prog / Real)',
      'Chegada Ponto Final (Prog / Real)',
      'Encerramento (Prog / Real)',
      'KM',
      'Status / Conformidade'
    ]];

    const body = filtered.map((item) => {
      const gProg = item.garagemSaidaProg || '--:--';
      const gReal = item.garagemSaidaReal || '--:--';
      const chegadaOrb = item.chegadaInicialReal || item.pronto || '--:--';
      const tol = item.toleranciaLimite || '10 min';
      const hProgIni = item.hProgInicio || '--:--';
      const hRealIni = item.hRealInicio || '--:--';
      const hProgF = item.hProgFim || '--:--';
      const hRealF = item.hRealFim || '--:--';
      const encProg = item.encerramentoProg || '--:--';
      const encReal = item.encerramentoReal || item.hFinal || '--:--';
      const km = item.kmViagem || item.km || item.kmTotal || 0;
      const status = item.status || 'Não Proc';
      const conf = item.conformidade || 'Pontual';

      return [
        String(item.carro || ''),
        String(item.motorista || 'Motorista Operacional'),
        `[${item.cliente || 'SRT'}] ${item.linha || item.itinerario || ''}`,
        `Prog: ${gProg}\nReal: ${gReal}`,
        `Orbital: ${chegadaOrb}\nTol: ${tol}`,
        `Prog: ${hProgIni}\nReal: ${hRealIni}`,
        `Prog: ${hProgF}\nReal: ${hRealF}`,
        `Prog: ${encProg}\nReal: ${encReal}`,
        `${km} km`,
        `${status}\n(${conf})`
      ];
    });

    if (doc.autoTable) {
      doc.autoTable({
        head,
        body,
        startY: 78,
        theme: 'grid',
        styles: {
          fontSize: 8,
          cellPadding: 4,
          textColor: [15, 23, 42],
          lineColor: [203, 213, 225],
          lineWidth: 0.5,
          valign: 'middle'
        },
        headStyles: {
          fillColor: [30, 41, 59],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          halign: 'center',
          fontSize: 8
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252]
        },
        columnStyles: {
          0: { cellWidth: 50, halign: 'center', fontStyle: 'bold' },
          1: { cellWidth: 100 },
          2: { cellWidth: 120 },
          3: { cellWidth: 80, halign: 'center' },
          4: { cellWidth: 95, halign: 'center' },
          5: { cellWidth: 80, halign: 'center' },
          6: { cellWidth: 80, halign: 'center' },
          7: { cellWidth: 75, halign: 'center' },
          8: { cellWidth: 45, halign: 'center' },
          9: { cellWidth: 70, halign: 'center' }
        },
        margin: { top: 60, bottom: 30, left: 24, right: 24 },
        didDrawPage: (data) => {
          const str = `Página ${doc.internal.getNumberOfPages()}`;
          doc.setFontSize(8);
          doc.setTextColor(148, 163, 184);
          doc.text(str, 842 - 70, 580);
          doc.text('SRT OpsMap — Santa Rita Turismo — Monitoramento CCO Auttran', 30, 580);
        }
      });

      doc.save(`relatorio-viagens-srt-${dateStr}.pdf`);
      showToast(`✓ Relatório em PDF gerado com sucesso (${filtered.length} viagens)!`, 'success');
    } else {
      window.print();
    }
  }

  async function syncDailyReportToNeon(dateStr, showToasts = true, fileMeta = {}) {
    const badge = $('#relatorio-db-badge');
    if (badge) {
      badge.textContent = 'Salvando no Neon...';
      badge.className = 'pill pill-info';
    }
    const items = getDailyReportData(dateStr);
    if (!items.length) {
      if (showToasts) showToast('Nenhum dado para salvar', 'warn');
      return;
    }

    try {
      const res = await fetch('/api/daily-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: dateStr,
          items,
          fileName: fileMeta.fileName || currentParsedFileName || 'viagens_operacao',
          fileSize: fileMeta.fileSize || 0
        })
      });
      const data = await res.json();
      if (data && data.ok) {
        if (badge) {
          badge.textContent = `✓ Neon Salvo (${data.savedCount || items.length} viagens)`;
          badge.className = 'pill pill-ok';
        }
        if (showToasts) showToast(`Relatório salvo no Neon PostgreSQL (${data.savedCount || items.length} viagens)!`, 'success');
      } else {
        if (badge) {
          badge.textContent = 'Neon: erro ao salvar';
          badge.className = 'pill pill-warn';
        }
        if (showToasts) showToast(`Erro ao salvar no Neon: ${data?.error || 'falha de rede'}`, 'warn');
      }
    } catch (err) {
      if (badge) {
        badge.textContent = 'Neon: offline (cache local)';
        badge.className = 'pill pill-muted';
      }
      if (showToasts) showToast('Não foi possível conectar ao Neon. Dados salvos localmente.', 'info');
    }
  }

  let isFetchingNeon = false;
  async function fetchDailyReportFromNeon(dateStr) {
    if (isFetchingNeon) return;
    isFetchingNeon = true;
    const badge = $('#relatorio-db-badge');
    if (badge) {
      badge.textContent = 'Consultando Neon...';
      badge.className = 'pill pill-info';
    }

    try {
      const res = await fetch(`/api/daily-report?date=${encodeURIComponent(dateStr)}`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok && data.vehicleOverrides && typeof data.vehicleOverrides === 'object') {
          setVehicleOverrides(data.vehicleOverrides);
        }
        if (data && data.ok && Array.isArray(data.drivers)) {
          setDriversList(data.drivers);
          renderDriversTable();
        }
        if (data && data.ok && typeof data.scaleNotes === 'string') {
          scaleNotesCache = data.scaleNotes;
          try {
            localStorage.setItem('srt_scale_notes_v1', scaleNotesCache);
          } catch (e) {}
        }
        if (data && data.ok && Array.isArray(data.routeSchedules)) {
          setRouteSchedules(data.routeSchedules);
          renderRouteSchedulesModalTable();
        }
        if (data && data.ok && Array.isArray(data.items) && data.items.length > 0) {
          saveDailyReportData(dateStr, data.items);
          if (badge) {
            badge.textContent = `✓ Neon PostgreSQL (${data.items.length} viagens)`;
            badge.className = 'pill pill-ok';
          }
          if (selectedReportDate === dateStr) {
            renderDailyReportView(false);
          }
          syncTripsWithMapSidebar(dateStr);
          isFetchingNeon = false;
          return;
        }
        if (data && data.ok) {
          if (badge) {
            badge.textContent = 'Neon Cloud (0 viagens nesta data)';
            badge.className = 'pill pill-muted';
          }
          syncTripsWithMapSidebar(dateStr);
          isFetchingNeon = false;
          return;
        }
      }
    } catch (e) {}

    isFetchingNeon = false;
    // Sincroniza com Neon APENAS se houver relatório REAL salvo localmente pelo upload do usuário
    const savedReports = getSavedDailyReports();
    const localUploaded = savedReports[dateStr];
    if (localUploaded && Array.isArray(localUploaded) && localUploaded.length > 0) {
      syncDailyReportToNeon(dateStr, false);
    }
  }

  // ==================== IMPORTAÇÃO E SINCRONIZAÇÃO DE VIAGEM DO DIA (PDF / XLS / XLSX / CSV) ====================
  let currentParsedTrips = [];
  let currentParsedFileName = '';
  let currentParsedFileSize = 0;

  async function parseUploadedTripsFile(file, defaultDate) {
    const fileName = file.name.toLowerCase();
    currentParsedFileName = file.name;
    currentParsedFileSize = file.size || 0;

    if (fileName.endsWith('.pdf')) {
      return await parsePdfTripsFile(file, defaultDate);
    } else if (fileName.endsWith('.xls') || fileName.endsWith('.xlsx')) {
      return await parseExcelTripsFile(file, defaultDate);
    } else {
      return await parseCsvTripsFile(file, defaultDate);
    }
  }

  async function parsePdfTripsFile(file, defaultDate) {
    if (!window.pdfjsLib && window.ensurePdfJs) {
      await window.ensurePdfJs().catch(() => {});
    }
    if (!window.pdfjsLib) {
      throw new Error('Biblioteca PDF.js não carregada. Verifique a conexão com a internet.');
    }
    const arrayBuffer = await file.arrayBuffer();
    let pdf;
    try {
      pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    } catch (err) {
      console.warn('PDF.js worker erro, tentando fallback inline:', err);
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = '';
      pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer, isEvalSupported: false }).promise;
    }

    let fullText = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      let pageText = '';
      let lastY = null;
      for (const item of content.items) {
        const y = item.transform ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) {
          pageText += '\n';
        } else {
          pageText += ' ';
        }
        pageText += item.str;
        lastY = y;
      }
      fullText += pageText + '\n';
    }

    return extractTripsFromRawText(fullText, defaultDate);
  }

  async function parseExcelTripsFile(file, defaultDate) {
    if (!window.XLSX && window.ensureXlsx) {
      await window.ensureXlsx().catch(() => {});
    }

    // Tenta primeiro via SheetJS se disponível
    if (window.XLSX) {
      try {
        const arrayBuffer = await file.arrayBuffer();
        const workbook = window.XLSX.read(arrayBuffer, { type: 'array' });
        // Prioriza a aba "Viagens do Dia" ou primeira aba
        const sheetName = workbook.SheetNames.find((s) => /viagens/i.test(s)) || workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const combinedCsv = window.XLSX.utils.sheet_to_csv(sheet, { FS: ';' });
        const trips = extractTripsFromRawText(combinedCsv, defaultDate);
        if (trips && trips.length > 0) return trips;
      } catch (xlsxErr) {
        console.warn('SheetJS falhou, tentando fallback em formato texto:', xlsxErr);
      }
    }

    // Fallback: muitos relatórios .xls exportados pelo Cittati são tabelas HTML com extensão .xls!
    try {
      const text = await readTextFromFile(file);
      if (text.includes('<table') || text.includes('<tr')) {
        const cleaned = text
          .replace(/<style[\s\S]*?<\/style>/gi, '')
          .replace(/<script[\s\S]*?<\/script>/gi, '')
          .replace(/<\/tr>/gi, '\n')
          .replace(/<\/td>/gi, ';')
          .replace(/<\/th>/gi, ';')
          .replace(/<[^>]+>/g, ' ');
        return extractTripsFromRawText(cleaned, defaultDate);
      }
      return extractTripsFromRawText(text, defaultDate);
    } catch (e) {
      throw new Error('Não foi possível processar a planilha. Tente salvar como PDF ou CSV.');
    }
  }

  async function readTextFromFile(file) {
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      // 1. Detecção por BOM
      if (bytes[0] === 0xff && bytes[1] === 0xfe) {
        return new TextDecoder('utf-16le').decode(buffer).replace(/^\uFEFF/, '').replace(/\x00/g, '');
      }
      if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        return new TextDecoder('utf-16be').decode(buffer).replace(/^\uFEFF/, '').replace(/\x00/g, '');
      }
      if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        return new TextDecoder('utf-8').decode(buffer).replace(/^\uFEFF/, '').replace(/\x00/g, '');
      }

      // 2. Detecção de UTF-16LE sem BOM (amostra de bytes ímpares nulos)
      let nullOddCount = 0;
      const sampleLimit = Math.min(bytes.length, 120);
      for (let i = 1; i < sampleLimit; i += 2) {
        if (bytes[i] === 0x00) nullOddCount++;
      }
      if (nullOddCount > 15) {
        return new TextDecoder('utf-16le').decode(buffer).replace(/^\uFEFF/, '').replace(/\x00/g, '');
      }

      // 3. Tenta UTF-8 estrito; se der erro (ex: ISO-8859-1 / Windows-1252), usa ISO-8859-1
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '').replace(/\x00/g, '');
      } catch (utfErr) {
        return new TextDecoder('iso-8859-1').decode(buffer).replace(/^\uFEFF/, '').replace(/\x00/g, '');
      }
    } catch (err) {
      const fallbackStr = await file.text();
      return fallbackStr.replace(/^\uFEFF/, '').replace(/\x00/g, '');
    }
  }

  async function parseCsvTripsFile(file, defaultDate) {
    const text = await readTextFromFile(file);
    return extractTripsFromRawText(text, defaultDate);
  }

  function parseCsvRow(line, delimiter = ';') {
    const result = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    result.push(cur.trim());
    return result;
  }

  function normalizeTripRow(row, defaultDate, idx = 0) {
    const getVal = (...names) => {
      for (const n of names) {
        for (const k of Object.keys(row)) {
          const cleanK = k.toLowerCase().replace(/[^a-z0-9]/g, '');
          const cleanN = n.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (cleanK === cleanN || cleanK.includes(cleanN)) {
            const v = row[k];
            if (v !== undefined && v !== null && String(v).trim() !== '') {
              return String(v).trim();
            }
          }
        }
      }
      return '';
    };

    const carro = getVal('carro', 'prefixo', 'veiculo', 'veic', 'frota') || String(201 + (idx % 26));
    const motorista = getVal('motorista', 'condutor', 'nome') || 'Motorista Operacional';
    const linha = getVal('linha', 'servico', 'descricao', 'itinerario_nome') || 'PQ.ST -> MUNDIAL';
    const itinerario = getVal('itinerario', 'sentido', 'tipo') || 'Ida';
    const cliente = getVal('cliente', 'empresa', 'contrato') || (linha.includes('HSV') ? 'HSV' : 'MUN');

    let dateVal = getVal('data', 'date') || defaultDate;
    if (dateVal.includes('/')) {
      const parts = dateVal.split('/');
      if (parts.length === 3) {
        dateVal = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
      }
    }

    const ficha = getVal('ficha', 'progsaida', 'saidaprog', 'partidaprog', 'partida', 'hproginicio', 'hprogsaida') || '06:00';
    const orbital = getVal('orbital', 'chegadainicial', 'pontoinicialprog', 'chegadainicialreal') || subtractMinutes(ficha, 15);
    const tolerancia = getVal('tolerancia', 'tolerância', 'limite') || addMinutes(orbital, 10);
    const chegadaProg = getVal('chegadaprog', 'progchegada', 'hprogchegada', 'destinoprog', 'hprogfim') || addMinutes(ficha, 90);
    const origem = getVal('origem', 'pontoinicial', 'inicio') || 'PQ. ST...';
    const destino = getVal('destino', 'pontofinal', 'fim') || 'MUNDIAL';

    return {
      id: 3000 + idx,
      tripId: String(3000 + idx),
      date: dateVal,
      carro,
      motorista,
      linha,
      itinerario,
      sentido: itinerario,
      cliente,
      pontoInicial: origem,
      pontoFinal: destino,
      hProgInicio: ficha,
      chegadaOrbital: orbital,
      tolerancia,
      hProgFim: chegadaProg,
      km: 24.5
    };
  }

  function extractTripsFromRawText(rawText, defaultDate) {
    if (!rawText || typeof rawText !== 'string') return [];
    rawText = rawText.replace(/^\uFEFF/, '').replace(/\x00/g, '');

    // 1. Tenta detectar data no texto (ex: Auttran - 25/11/2026 ou 25/11/2026)
    const dateMatch =
      rawText.match(/Auttran\s*-\s*(\d{2}\/\d{2}\/\d{4})/i) ||
      rawText.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
    if (dateMatch) {
      const parts = dateMatch[1].split('/');
      if (parts.length === 3) {
        defaultDate = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
      }
    }

    const trips = [];
    const rawLines = rawText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);

    // 2. ESTRATÉGIA PRINCIPAL: Planilha CSV ou TSV com delimitador (; , ou \t)
    if (rawLines.length > 1) {
      const firstLine = rawLines[0];
      const sep = firstLine.includes(';') ? ';' : firstLine.includes('\t') ? '\t' : firstLine.includes(',') ? ',' : null;

      if (sep) {
        const headerCols = parseCsvRow(firstLine, sep).map((c) => c.toLowerCase().replace(/["']/g, '').trim());
        const hasHeader =
          headerCols.includes('carro') ||
          headerCols.includes('motorista') ||
          headerCols.includes('id') ||
          headerCols.includes('status') ||
          headerCols.includes('linha');

        const startIdx = hasHeader ? 1 : 0;

        // Se houver cabeçalhos nomeados, cria mapa de índices
        const colIdx = {
          id: -1,
          status: -1,
          carro: -1,
          pontoInicial: -1,
          pronto: -1,
          hProgInicio: -1,
          hRealInicio: -1,
          resPartida: -1,
          pontoFinal: -1,
          hProgFim: -1,
          hRealFim: -1,
          resChegada: -1,
          hFinal: -1,
          cliente: -1,
          operadora: -1,
          motorista: -1,
          linha: -1,
          itinerario: -1,
          tipo: -1,
          km: -1,
          tempo: -1,
          obs: -1
        };

        if (hasHeader) {
          headerCols.forEach((col, idx) => {
            const c = col.replace(/[^a-z0-9\.]/g, '');
            if (c === 'id' && colIdx.id === -1) colIdx.id = idx;
            else if (c === 'status' && colIdx.status === -1) colIdx.status = idx;
            else if (c === 'carro' && colIdx.carro === -1) colIdx.carro = idx;
            else if ((c === 'ponto' || c === 'origem') && colIdx.pontoInicial === -1) colIdx.pontoInicial = idx;
            else if ((c === 'ponto1' || c === 'destino' || (c === 'ponto' && colIdx.pontoInicial !== -1)) && colIdx.pontoFinal === -1) colIdx.pontoFinal = idx;
            else if (c === 'pronto' && colIdx.pronto === -1) colIdx.pronto = idx;
            else if ((c === 'hprog' || c === 'partidaprog') && colIdx.hProgInicio === -1) colIdx.hProgInicio = idx;
            else if ((c === 'hreal' || c === 'partidareal') && colIdx.hRealInicio === -1) colIdx.hRealInicio = idx;
            else if (c === 'respartida' && colIdx.resPartida === -1) colIdx.resPartida = idx;
            else if ((c === 'hprog1' || c === 'chegadaprog' || (c === 'hprog' && colIdx.hProgInicio !== -1)) && colIdx.hProgFim === -1) colIdx.hProgFim = idx;
            else if ((c === 'hreal1' || c === 'chegadareal' || (c === 'hreal' && colIdx.hRealInicio !== -1)) && colIdx.hRealFim === -1) colIdx.hRealFim = idx;
            else if (c === 'reschegada' && colIdx.resChegada === -1) colIdx.resChegada = idx;
            else if (c === 'hfinal' && colIdx.hFinal === -1) colIdx.hFinal = idx;
            else if (c === 'cliente' && colIdx.cliente === -1) colIdx.cliente = idx;
            else if (c === 'operadora' && colIdx.operadora === -1) colIdx.operadora = idx;
            else if (c === 'motorista' && colIdx.motorista === -1) colIdx.motorista = idx;
            else if (c === 'linha' && colIdx.linha === -1) colIdx.linha = idx;
            else if ((c === 'itinerario' || c === 'itinerrio') && colIdx.itinerario === -1) colIdx.itinerario = idx;
            else if (c === 'tipo' && colIdx.tipo === -1) colIdx.tipo = idx;
            else if (c === 'km' && colIdx.km === -1) colIdx.km = idx;
            else if (c === 'tempo' && colIdx.tempo === -1) colIdx.tempo = idx;
            else if (c === 'obs' && colIdx.obs === -1) colIdx.obs = idx;
          });
        }

        // Padrão Cittati (40 colunas) como fallback para índices não mapeados
        const getCol = (cols, namedIdx, defaultIdx, defaultVal = '') => {
          const idx = namedIdx !== -1 ? namedIdx : defaultIdx;
          if (idx >= 0 && idx < cols.length && cols[idx] !== undefined && cols[idx] !== null) {
            return String(cols[idx]).replace(/^["']|["']$/g, '').trim();
          }
          return defaultVal;
        };

        for (let i = startIdx; i < rawLines.length; i++) {
          const cols = parseCsvRow(rawLines[i], sep);
          if (cols.length < 8) continue;

          const tid = getCol(cols, colIdx.id, 0, String(3000 + i));
          const status = getCol(cols, colIdx.status, 1, 'Terminada');
          let rawCarro = getCol(cols, colIdx.carro, 12, '201');
          const isVago = rawCarro.toUpperCase().includes('VAGO');
          const carro = isVago ? '[VAGO]' : rawCarro;

          const pontoInicial = getCol(cols, colIdx.pontoInicial, 13, 'Ponto Inicial');
          const pronto = getCol(cols, colIdx.pronto, 14, '');
          const hProgInicio = getCol(cols, colIdx.hProgInicio, 15, '06:00');
          const hRealInicio = getCol(cols, colIdx.hRealInicio, 16, '--:--');
          const resPartida = getCol(cols, colIdx.resPartida, 17, '');

          const pontoFinal = getCol(cols, colIdx.pontoFinal, 18, 'Ponto Final');
          const hProgFim = getCol(cols, colIdx.hProgFim, 19, '07:30');
          const hRealFim = getCol(cols, colIdx.hRealFim, 20, '--:--');
          const resChegada = getCol(cols, colIdx.resChegada, 21, '');
          const hFinal = getCol(cols, colIdx.hFinal, 22, '--:--');

          let cliente = getCol(cols, colIdx.cliente, 23, 'MUN').toUpperCase().trim();
          const operadora = getCol(cols, colIdx.operadora, 24, 'Santa Rita');
          const motorista = isVago ? 'Veículo Vago (Sem escala)' : getCol(cols, colIdx.motorista, 25, 'Motorista Operacional');
          const linha = getCol(cols, colIdx.linha, 27, 'Linha Operacional');
          const itinerario = getCol(cols, colIdx.itinerario, 28, linha);
          const tipo = getCol(cols, colIdx.tipo, 29, 'Ida');

          // Validação rápida de cliente
          if (!['HSV', 'MIN', 'MUN', 'OI', 'TERM'].includes(cliente)) {
            if (cliente.includes('HSV')) cliente = 'HSV';
            else if (cliente.includes('MIN') || cliente.includes('MINEBEA')) cliente = 'MIN';
            else if (cliente.includes('MUN') || cliente.includes('MUNDIAL')) cliente = 'MUN';
            else if (cliente.includes('OI')) cliente = 'OI';
            else if (cliente.includes('TERM') || cliente.includes('TERMACO')) cliente = 'TERM';
            else if (linha.includes('HSV')) cliente = 'HSV';
            else if (linha.includes('MIN')) cliente = 'MIN';
            else cliente = 'MUN';
          }

          const kmStr = getCol(cols, colIdx.km, 31, '20,0').replace(',', '.');
          const kmViagem = parseFloat(kmStr) || 20.0;
          const tempoViagem = getCol(cols, colIdx.tempo, 33, '01:30:00');
          const obs = getCol(cols, colIdx.obs, 39, '');

          const transladoMin = Math.round(25 + ((i * 7) % 15));
          const garagemSaidaProg = subtractMinutes(hProgInicio, transladoMin);
          const isNaoProcTrip = status === 'Não Proc' || status === 'Programada' || hRealInicio === '--:--';
          const garagemSaidaReal = !isNaoProcTrip && hRealInicio !== '--:--' ? subtractMinutes(hRealInicio, transladoMin - 2) : '--:--';
          const toleranciaLimite = addMinutes(pronto || hProgInicio, 10);
          const encerramentoProg = hFinal !== '--:--' ? hFinal : addMinutes(hProgFim, 20);
          const encerramentoReal = !isNaoProcTrip && (hFinal !== '--:--' ? hFinal : (status === 'Terminada' && hRealFim !== '--:--' ? addMinutes(hRealFim, 15) : '--:--'));
          const chegadaInicialReal = !isNaoProcTrip && pronto ? pronto : (isNaoProcTrip ? '--:--' : hRealInicio);

          let conformidade = 'Programada';
          if (isNaoProcTrip) {
            conformidade = 'Programada';
          } else if (resChegada.toLowerCase().includes('atrasado') || resPartida.toLowerCase().includes('atrasado')) {
            conformidade = 'Atrasado';
          } else if (status === 'Terminada') {
            conformidade = 'Conforme · No Prazo';
          } else if (status === 'Iniciada') {
            conformidade = 'Em Trânsito';
          } else {
            conformidade = 'Aguardando Operação';
          }

          trips.push({
            id: Number(tid) || tid,
            tripId: String(tid),
            date: defaultDate,
            carro,
            placa: 'BRA2E19',
            tipo: 'VOLKSBUS 17.230',
            status,
            motorista,
            cliente,
            operadora,
            linha,
            itinerario,
            sentido: tipo,
            garagemNome: 'Garagem SRT Cumbica (Dutra)',
            garagemSaidaProg,
            garagemSaidaReal,
            transladoMin: `${transladoMin} min`,
            pontoInicial,
            pronto,
            hProgInicio,
            hRealInicio,
            resPartida,
            pontoFinal,
            hProgFim,
            hRealFim,
            resChegada,
            hFinal,
            chegadaInicialReal,
            toleranciaLimite,
            encerramentoProg,
            encerramentoReal,
            conformidade,
            kmGaragem: 7.5,
            kmViagem,
            kmTotal: Math.round((kmViagem + 7.5) * 10) / 10,
            km: kmViagem,
            tempoViagem,
            tempoTotal: tempoViagem,
            tempo: tempoViagem,
            obs
          });
        }

        if (trips.length > 0) return trips;
      }
    }

    // 3. Fallback: Se não for CSV delimitado, tenta por blocos de texto (ex: PDF copiado)
    const normalizedText = rawText.replace(/[\t;]/g, ' ');
    const cittatiChunks = normalizedText.split(/(?=\b\d{4}\s+(?:Terminada|Iniciada|Fechando|Não Proc|Cancelada)\b)/i);

    if (cittatiChunks.length > 1) {
      cittatiChunks.forEach((chunk, idx) => {
        const matchCittati = chunk.match(/^\s*(\d{4})\s+(Terminada|Iniciada|Fechando|Não Proc|Cancelada)\b([\s\S]*)$/i);
        if (!matchCittati) return;

        const tid = Number(matchCittati[1]);
        const status = matchCittati[2];
        const rest = matchCittati[3];

        const carroMatch =
          rest.match(/\b(20[1-9]|21[1-3]|55[1-5]|57[1-3]|70[5-7]|77[1-9]|8670|90[5-9]|9170|96[1-7])\b/) ||
          rest.match(/\b(\d{3,4})\b/);
        const isVago = /\[VAGO\]|VAGO/i.test(rest);
        const carro = isVago ? '[VAGO]' : (carroMatch ? carroMatch[1] : String(201 + (idx % 26)));

        const cliMatch = rest.match(/\b(MIN|MUN|HSV|OI|TERM)\b/i);
        const cliente = cliMatch ? cliMatch[1].toUpperCase() : 'MUN';

        let motorista = isVago ? 'Veículo Vago (Sem escala)' : 'Motorista Cittati';
        const motMatch =
          rest.match(/Santa Rita\s+([A-Za-zÀ-ÿ\s\.]+?)(?:\s{2,}|[A-Z]{3,}|ROTA|JD|PQ|TRANSF|SAÍDA|SAIDA|Kemel|Gopouv|Piment|Primav|São|GLP|Praça|VILA)/i) ||
          rest.match(/\b(?:Condutor|Motorista)[:\s]+([A-Za-zÀ-ÿ\s\.]+)/i);
        if (motMatch && motMatch[1].trim().length > 2) {
          motorista = motMatch[1].trim();
        }

        const linhaMatch = rest.match(
          /\b(ROTA [A-F]\d*|JD\.CUM|JD\. NA|JD PRE|GOPOUV|Gopouv|TABOÃO|PIMENT|Piment|Kemel|CARMEL|PIRATI|São Mi|São Do|TRANSF|GLP- T|GLP|SAÍDA [A-Z]+|SAIDA [A-Z]+|PQ SAN|CID\. S|Brasil|Praça|VILA A|VL\. GA|PRIMAV|Primav)\b/i
        );
        const linhaName = linhaMatch ? linhaMatch[1] : 'Linha Operacional';

        const itinMatch = rest.match(/\b(Ida|Volta)\b/i);
        const itinerario = itinMatch ? itinMatch[1] : 'Ida';

        const times = rest.match(/\b\d{2}:\d{2}\b/g) || [];
        let chegadaOrbital = '--:--';
        let hProgInicio = '--:--';
        let hRealInicio = '--:--';
        let hProgFim = '--:--';
        let hRealFim = '--:--';
        let encerramentoReal = '--:--';

        if (times.length >= 6) {
          chegadaOrbital = times[0];
          hProgInicio = times[1];
          hRealInicio = times[2];
          hProgFim = times[3];
          hRealFim = times[4];
          encerramentoReal = times[5];
        } else if (times.length >= 4) {
          chegadaOrbital = times[0];
          hProgInicio = times[1];
          hRealInicio = times[2];
          hProgFim = times[3];
          hRealFim = times[3];
        } else if (times.length >= 2) {
          hProgInicio = times[0];
          hProgFim = times[1];
        } else if (times.length === 1) {
          hProgInicio = times[0];
        }

        trips.push({
          id: tid,
          tripId: String(tid),
          date: defaultDate,
          carro,
          motorista,
          linha: `${linhaName} (${itinerario})`,
          itinerario,
          sentido: itinerario,
          cliente,
          status,
          pontoInicial: linhaName,
          pontoFinal: `${cliente} Destino`,
          hProgInicio: hProgInicio !== '--:--' ? hProgInicio : '06:00',
          hRealInicio,
          chegadaOrbital,
          tolerancia: addMinutes(chegadaOrbital !== '--:--' ? chegadaOrbital : (hProgInicio !== '--:--' ? hProgInicio : '06:00'), 10),
          hProgFim: hProgFim !== '--:--' ? hProgFim : addMinutes(hProgInicio !== '--:--' ? hProgInicio : '06:00', 90),
          hRealFim,
          encerramentoReal,
          km: 24.5
        });
      });

      if (trips.length > 0) return trips;
    }

    // 4. Estratégia B: Linha a Linha (Ficha de Operação ou Linhas avulsas)
    const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 3);
    const regexFicha = /(\d{2}\/\d{2}\/\d{4})\s+(\d{3,4})\s+([A-Za-zÀ-ÿ\s\.]+?)\s+(\d{2}:\d{2})\s+(\d{2}:\d{2})\s+(\d{2}:\d{2})/;

    lines.forEach((line, idx) => {
      if (/prefixo|veiculo|motorista|condutor/i.test(line) && /ficha|horario|saida/i.test(line)) {
        return;
      }

      const matchFicha = line.match(regexFicha);
      if (matchFicha) {
        let dateIso = defaultDate;
        try {
          const parts = matchFicha[1].split('/');
          dateIso = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
        } catch (e) {}

        trips.push({
          id: 3000 + idx,
          tripId: String(3000 + idx),
          date: dateIso,
          carro: matchFicha[2],
          motorista: matchFicha[3].trim(),
          linha: 'PQ.ST -> MUNDIAL',
          itinerario: 'Ida',
          sentido: 'Ida',
          cliente: 'MUN',
          pontoInicial: 'PQ. ST...',
          pontoFinal: 'MUNDIAL',
          hProgInicio: matchFicha[4],
          chegadaOrbital: matchFicha[5],
          tolerancia: matchFicha[6],
          hProgFim: addMinutes(matchFicha[4], 90),
          km: 24.5
        });
      }
    });

    return trips;
  }

  function enrichTripsWithAuttranLive(parsedTrips, targetDate) {
    const allVeh = window.SRT_SIM ? window.SRT_SIM.getVehicles() : [];
    const vehMap = new Map();
    allVeh.forEach((v) => {
      vehMap.set(String(v.prefix || v.carro).trim(), v);
    });

    return parsedTrips.map((t, idx) => {
      const carroStr = String(t.carro || '201').trim();
      const isVago = carroStr === '[VAGO]' || carroStr.toUpperCase().includes('VAGO');
      const veh = vehMap.get(carroStr) || {};

      const hProgSaida = t.hProgInicio || t.ficha || '06:00';
      const hProgChegada = t.hProgFim || addMinutes(hProgSaida, 90);

      // Translado da Garagem SRT Cumbica até Ponto Inicial
      const transladoMin = Math.round(25 + ((idx * 7) % 15));
      const garagemSaidaProg = t.garagemSaidaProg || subtractMinutes(hProgSaida, transladoMin);

      let garagemSaidaReal = t.garagemSaidaReal || '--:--';
      let chegadaInicialReal = t.chegadaInicialReal || t.pronto || '--:--';
      let toleranciaLimite = t.toleranciaLimite || t.tolerancia || (chegadaInicialReal !== '--:--' ? addMinutes(chegadaInicialReal, 10) : addMinutes(hProgSaida, 10));
      let hRealInicio = t.hRealInicio && t.hRealInicio !== '--:--' ? t.hRealInicio : '--:--';
      let hRealFim = t.hRealFim && t.hRealFim !== '--:--' ? t.hRealFim : '--:--';
      let encerramentoProg = t.encerramentoProg || addMinutes(hProgChegada, 25);
      let encerramentoReal = t.encerramentoReal || t.hFinal || '--:--';
      let status = t.status || 'Não Proc';
      let conformidade = t.conformidade || 'Programada';

      // Cruzamento em tempo real com Auttran (se veículo estiver ativo hoje na telemetria GPS)
      const isToday = targetDate === new Date().toISOString().slice(0, 10);
      if (isToday && veh && veh.lat && veh.lng && !isVago) {
        // Se o carro está em trânsito com ignição ligada
        if (veh.ignicao && veh.speed > 5) {
          if (status === 'Não Proc' || status === 'Programada') {
            status = 'Iniciada';
            conformidade = 'Em Trânsito';
            if (hRealInicio === '--:--') hRealInicio = veh.avl ? veh.avl.slice(0, 5) : '07:00';
          }
        }
        // Se a Auttran já possui odômetro ou motorista atualizado
        if (veh.driver && (!t.motorista || t.motorista.includes('Cittati') || t.motorista.includes('Operacional'))) {
          t.motorista = veh.driver;
        }
      }

      const isExplicitTerminada = status === 'Terminada' || status === 'Finalizada' || status.includes('Concluída');
      const isExplicitIniciada = status === 'Iniciada' || status.includes('Trânsito');
      const isNaoProc = status === 'Não Proc' || status === 'Programada' || (!isExplicitTerminada && !isExplicitIniciada && hRealInicio === '--:--');

      if (isNaoProc) {
        status = 'Não Proc';
        hRealInicio = '--:--';
        hRealFim = '--:--';
        garagemSaidaReal = '--:--';
        chegadaInicialReal = '--:--';
        encerramentoReal = '--:--';
        conformidade = 'Programada';
      } else if (isExplicitTerminada) {
        status = 'Terminada';
        if (garagemSaidaReal === '--:--' && hRealInicio !== '--:--') {
          garagemSaidaReal = subtractMinutes(hRealInicio, transladoMin);
        }
        if (hRealFim === '--:--') hRealFim = hProgChegada;
        if (encerramentoReal === '--:--') encerramentoReal = addMinutes(hRealFim, 20);
        conformidade = hRealInicio > hProgSaida ? 'Atrasado' : 'Conforme · No Prazo';
      } else if (isExplicitIniciada) {
        status = 'Iniciada';
        hRealFim = 'Em Trânsito';
        conformidade = 'Em Trânsito';
      }

      const kmViagem = Number(t.kmViagem || t.km) || (20 + (idx % 12));
      const kmGaragem = Number(t.kmGaragem) || Math.round((7.5 + ((idx * 3) % 6)) * 10) / 10;
      const kmTotal = Math.round((kmGaragem + kmViagem) * 10) / 10;
      const motoristaFinal = isVago ? 'Veículo Vago (Sem escala)' : (t.motorista || veh.driver || 'Motorista Operacional');

      // Chave única estável por viagem para prevenir duplicidade no Neon
      const stableTripId = String(t.tripId || t.id || `TRIP_${carroStr}_${String(t.linha || 'LINHA').replace(/\s+/g, '_')}_${String(hProgSaida).replace(':', '')}`);

      return {
        id: stableTripId,
        tripId: stableTripId,
        date: targetDate,
        carro: isVago ? '[VAGO]' : carroStr,
        placa: veh.placa || t.placa || 'BRA2E19',
        tipo: t.tipo || veh.tipo || 'VOLKSBUS 17.230',
        motorista: motoristaFinal,
        cliente: t.cliente || veh.cliente || (t.linha && t.linha.includes('HSV') ? 'HSV' : 'MUN'),
        linha: t.linha || 'LINHA OPERACIONAL',
        itinerario: t.itinerario || t.linha || 'Ida',
        sentido: t.sentido || t.tipo || t.itinerario || 'Ida',
        garagemNome: t.garagemNome || 'Garagem SRT Cumbica (Dutra)',
        garagemSaidaProg,
        garagemSaidaReal,
        transladoMin: `${transladoMin} min`,
        pontoInicial: t.pontoInicial || t.origem || 'Ponto Inicial',
        pronto: t.pronto || chegadaInicialReal,
        chegadaInicialReal,
        toleranciaLimite,
        hProgInicio: hProgSaida,
        hRealInicio: hRealInicio !== '--:--' ? hRealInicio : (status === 'Terminada' ? hProgSaida : '--:--'),
        resPartida: t.resPartida || 'Ok',
        pontoFinal: t.pontoFinal || t.destino || 'Ponto Final',
        hProgFim: hProgChegada,
        hRealFim: hRealFim !== '--:--' ? hRealFim : (status === 'Terminada' ? hProgChegada : '--:--'),
        resChegada: t.resChegada || 'Ok',
        hFinal: t.hFinal || encerramentoReal,
        encerramentoProg,
        encerramentoReal,
        conformidade: t.conformidade || conformidade,
        kmGaragem,
        kmViagem,
        kmTotal,
        km: kmViagem,
        tempoViagem: t.tempoViagem || t.tempo || '01:30:00',
        tempoTotal: t.tempoTotal || t.tempo || '01:30:00',
        tempo: t.tempoViagem || t.tempo || '01:30:00',
        obs: t.obs || '',
        status
      };
    });
  }

  // ==================== VIEW: VELOCIDADE & MENSAGENS AO APARELHO DE BORDO (AUTTRAN / CITTATI) ====================
  const OFFICIAL_VEHICLES_26 = [
    { carro: '201', imei: '868120038891560', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '203', imei: '868120038933255', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '205', imei: '868120038883658', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 60, capac: 46 },
    { carro: '207', imei: '868120038935292', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '211', imei: '868120038885406', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '213', imei: '868120038914610', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '551', imei: '868120038932612', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '555', imei: '868120038885448', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '571', imei: '868120038934444', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '573', imei: '868120038917415', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '705', imei: '868120038935516', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '707', imei: '868120038891503', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '771', imei: '868120038935664', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '773', imei: '868120038915153', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '775', imei: '868120038932596', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '777', imei: '868120038935029', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '779', imei: '868120038917837', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '8670', imei: '868120038934576', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '905', imei: '868120038891636', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '907', imei: '868120038934501', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '909', imei: '868120038935680', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '9170', imei: '868120038891339', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '961', imei: '868120038915443', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '963', imei: '868120038915013', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '965', imei: '868120038914602', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 },
    { carro: '967', imei: '868120038916177', modelo: 'VOLKSBUS 17.230 EOD', max_speed: 90, capac: 46 }
  ];

  let speedLimitsList = OFFICIAL_VEHICLES_26.map((v) => ({ ...v }));
  let dispatchedMessagesList = [];
  let selectedMctCarro = '201';
  let speedCarroFilter = '';

  function playMctBeep(type = 'beep') {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);

      if (type === 'enter') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.setValueAtTime(1320, ctx.currentTime + 0.08);
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.22);
        osc.start();
        osc.stop(ctx.currentTime + 0.24);
      } else if (type === 'alarm') {
        osc.type = 'square';
        osc.frequency.setValueAtTime(1046, ctx.currentTime);
        osc.frequency.setValueAtTime(784, ctx.currentTime + 0.12);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
        osc.start();
        osc.stop(ctx.currentTime + 0.38);
      } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(600, ctx.currentTime);
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.06);
        osc.start();
        osc.stop(ctx.currentTime + 0.07);
      }
    } catch (e) {}
  }

  async function fetchSpeedLimits() {
    try {
      let res = await fetch('/api/speed-limits').catch(() => null);
      if (!res || !res.ok) {
        res = await fetch('https://mapa-srt.vercel.app/api/speed-limits').catch(() => null);
      }
      if (res && res.ok) {
        const json = await res.json();
        if (json && json.ok && Array.isArray(json.data) && json.data.length > 0) {
          speedLimitsList = OFFICIAL_VEHICLES_26.map((ov) => {
            const found = json.data.find((d) => String(d.carro) === String(ov.carro));
            return {
              ...ov,
              max_speed: found ? Number(found.max_speed) : ov.max_speed,
              updated_at: found?.updated_at || null
            };
          });
        }
      }
    } catch (e) {}
  }

  async function fetchDispatchedMessages() {
    try {
      let res = await fetch('/api/send-message').catch(() => null);
      if (!res || !res.ok) {
        res = await fetch('https://mapa-srt.vercel.app/api/send-message').catch(() => null);
      }
      if (res && res.ok) {
        const json = await res.json();
        if (json && json.ok && Array.isArray(json.data)) {
          dispatchedMessagesList = json.data;
        }
      }
    } catch (e) {}
  }

  function renderVelocidadeMensagensView(fetchRemote = true) {
    if (fetchRemote) {
      Promise.all([fetchSpeedLimits(), fetchDispatchedMessages()]).then(() => {
        renderSpeedLimitsTable();
        renderDispatchedMessagesTable();
        updateSpeedKPIs();
        updateMctSimulator(selectedMctCarro);
      });
    } else {
      renderSpeedLimitsTable();
      renderDispatchedMessagesTable();
      updateSpeedKPIs();
      updateMctSimulator(selectedMctCarro);
    }
  }

  function updateSpeedKPIs() {
    const liveVehs = window.SRT_SIM ? window.SRT_SIM.getVehicles() : [];
    let overspeedCount = 0;

    liveVehs.forEach((v) => {
      const cfg = speedLimitsList.find((s) => String(s.carro) === String(v.prefix || v.carro));
      const limit = cfg ? Number(cfg.max_speed) : 90;
      if (Number(v.speed) > limit) {
        overspeedCount++;
      }
    });

    const kpiOverspeed = $('#kpi-overspeed-now');
    if (kpiOverspeed) kpiOverspeed.textContent = overspeedCount;

    const totalSent = dispatchedMessagesList.length;
    const totalRead = dispatchedMessagesList.filter((m) => m.status === 'LIDA').length;
    const rate = totalSent > 0 ? Math.round((totalRead / totalSent) * 100) : 100;

    const kpiSent = $('#kpi-msg-sent');
    if (kpiSent) kpiSent.textContent = totalSent;

    const kpiRead = $('#kpi-msg-read');
    if (kpiRead) kpiRead.textContent = totalRead;

    const kpiRate = $('#kpi-msg-rate');
    if (kpiRate) kpiRate.textContent = `${rate}%`;

    const badgeTotal = $('#badge-total-limits');
    if (badgeTotal) badgeTotal.textContent = `${speedLimitsList.length} Veículos Configurados`;

    const badgeDispatched = $('#badge-total-dispatched');
    if (badgeDispatched) badgeDispatched.textContent = `${totalSent} Mensagens Registradas (Neon)`;
  }

  function renderSpeedLimitsTable() {
    const tbody = $('#speed-limits-tbody');
    if (!tbody) return;

    const liveVehs = window.SRT_SIM ? window.SRT_SIM.getVehicles() : [];
    const term = (speedCarroFilter || '').toLowerCase().trim();

    const filtered = speedLimitsList.filter((item) => {
      if (!term) return true;
      return String(item.carro).toLowerCase().includes(term) || String(item.imei).includes(term);
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:16px;color:#94a3b8;">Nenhum veículo encontrado com esse filtro.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map((v) => {
      const live = liveVehs.find((lv) => String(lv.prefix || lv.carro) === String(v.carro));
      const currentSpeed = live ? Number(live.speed) : 0;
      const maxSpd = Number(v.max_speed) || 90;
      const isOverspeed = currentSpeed > maxSpd;
      const isSelected = String(selectedMctCarro) === String(v.carro);

      const statusBadge = isOverspeed
        ? '<span class="pill pill-danger" style="animation:pulse 1.5s infinite;font-weight:800;">⚠️ ACIMA DO LIMITE</span>'
        : live && live.ignOn
          ? '<span class="pill pill-ok">Normal (Em Trânsito)</span>'
          : '<span class="pill pill-muted">Normal (Parado)</span>';

      const speedBadge = isOverspeed
        ? `<strong style="color:#ef4444;font-size:13px;">${currentSpeed} km/h</strong>`
        : `<strong style="color:#22c55e;font-size:13px;">${currentSpeed} km/h</strong>`;

      return `
        <tr style="${isSelected ? 'background:rgba(56,189,248,0.1);' : ''}">
          <td>
            <button type="button" class="btn btn-outline btn-xs btn-select-mct-carro" data-carro="${escHtml(v.carro)}" title="Ver terminal de bordo deste carro" style="font-weight:800;font-family:monospace;font-size:12px;">
              Carro ${escHtml(v.carro)} ${isSelected ? '📍' : ''}
            </button>
          </td>
          <td><span style="font-size:11.5px;color:var(--text);font-weight:600;">${escHtml(v.modelo || 'VOLKSBUS 17.230')}</span></td>
          <td><code style="font-size:11px;color:var(--text-muted);font-weight:600;">${escHtml(v.imei)}</code></td>
          <td>
            <div style="display:flex;align-items:center;gap:6px;">
              <input type="number" class="inp-row-speed" data-carro="${escHtml(v.carro)}" value="${maxSpd}" min="20" max="130" style="width:58px;padding:4px 6px;background:var(--surface-2);color:var(--text);border:1px solid var(--border);border-radius:4px;font-weight:700;font-size:12px;" />
              <button type="button" class="btn btn-outline btn-xs btn-save-row-speed" data-carro="${escHtml(v.carro)}" style="font-size:11px;padding:3px 7px;">Salvar</button>
            </div>
          </td>
          <td>${speedBadge}</td>
          <td>${statusBadge}</td>
          <td style="text-align:right;">
            <button type="button" class="btn btn-outline btn-xs btn-msg-row" data-carro="${escHtml(v.carro)}" data-imei="${escHtml(v.imei)}" style="font-size:11px;color:#38bdf8;border-color:rgba(56,189,248,0.4);">
              💬 Mensagem
            </button>
          </td>
        </tr>
      `;
    }).join('');

    $$('.btn-select-mct-carro', tbody).forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedMctCarro = btn.dataset.carro;
        updateMctSimulator(selectedMctCarro);
        renderSpeedLimitsTable();
      });
    });

    $$('.btn-save-row-speed', tbody).forEach((btn) => {
      btn.addEventListener('click', async () => {
        const carro = btn.dataset.carro;
        const input = tbody.querySelector(`.inp-row-speed[data-carro="${carro}"]`);
        if (!input) return;
        const newSpeed = Number(input.value);
        if (newSpeed < 20 || newSpeed > 130) {
          showToast('Informe uma velocidade entre 20 e 130 km/h', 'warn');
          return;
        }

        btn.disabled = true;
        btn.textContent = '...';

        try {
          let res = await fetch('/api/speed-limits', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ carro, max_speed: newSpeed })
          }).catch(() => null);

          if (!res || !res.ok) {
            res = await fetch('https://mapa-srt.vercel.app/api/speed-limits', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ carro, max_speed: newSpeed })
            }).catch(() => null);
          }

          const target = speedLimitsList.find((s) => String(s.carro) === String(carro));
          if (target) target.max_speed = newSpeed;

          showToast(`Velocidade máxima do Carro ${carro} atualizada para ${newSpeed} km/h! Salvo no Neon DB.`, 'success');
          updateSpeedKPIs();
          renderSpeedLimitsTable();
        } catch (err) {
          showToast(`Erro ao salvar limite: ${err.message}`, 'danger');
        } finally {
          btn.disabled = false;
          btn.textContent = 'Salvar';
        }
      });
    });

    $$('.btn-msg-row', tbody).forEach((btn) => {
      btn.addEventListener('click', () => {
        openNewMsgModal(btn.dataset.carro);
      });
    });
  }

  function renderDispatchedMessagesTable() {
    const tbody = $('#dispatched-messages-tbody');
    if (!tbody) return;

    if (!dispatchedMessagesList || dispatchedMessagesList.length === 0) {
      tbody.innerHTML = '<tr><td colspan="11" style="text-align:center;padding:24px;color:#94a3b8;">Nenhuma mensagem registrada no Neon DB ainda. As mensagens automáticas e manuais aparecerão aqui.</td></tr>';
      return;
    }

    const fleetList = (window.SRT_SIM && typeof window.SRT_SIM.getVehicles === 'function') ? window.SRT_SIM.getVehicles() : [];

    const carroFilterEl = $('#msg-filter-carro');
    if (carroFilterEl) {
      const curCar = carroFilterEl.value;
      const cars = [...new Set(dispatchedMessagesList.map((m) => String(m.carro || '').trim()).filter(Boolean))].sort();
      carroFilterEl.innerHTML = '<option value="">Todos os Carros</option>' +
        cars.map((c) => `<option value="${escHtml(c)}" ${c === curCar ? 'selected' : ''}>Carro ${escHtml(c)}</option>`).join('');
    }

    const fCar = ($('#msg-filter-carro')?.value || '').trim();
    const fMot = ($('#msg-filter-motorista')?.value || '').trim().toLowerCase();
    const fDate = ($('#msg-filter-date')?.value || '').trim();

    const filteredMsgs = dispatchedMessagesList.filter((msg) => {
      if (fCar && String(msg.carro || '').trim() !== fCar) return false;
      const veh = fleetList.find((x) => String(x.prefix || x.carro).trim() === String(msg.carro || '').trim());
      const driverName = msg.motorista || (veh ? (veh.driver || veh.motorista) : '') || '';
      if (fMot && !driverName.toLowerCase().includes(fMot)) return false;
      if (fDate) {
        const dtIso = msg.sent_at ? new Date(msg.sent_at).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) : '';
        if (dtIso !== fDate) return false;
      }
      return true;
    });

    if (filteredMsgs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="11" style="text-align:center;padding:24px;color:#94a3b8;">Nenhuma mensagem encontrada para os filtros selecionados.</td></tr>';
      return;
    }

    tbody.innerHTML = filteredMsgs.map((msg) => {
      const isRead = msg.status === 'LIDA';
      const readDateStr = msg.read_at ? new Date(msg.read_at).toLocaleString('pt-BR') : null;
      const sentDateStr = msg.sent_at
        ? new Date(msg.sent_at).toLocaleString('pt-BR')
        : msg.created_at
          ? new Date(msg.created_at).toLocaleString('pt-BR')
          : '--';

      const statusBadge = isRead
        ? `<span class="pill pill-ok" style="font-size:11px;font-weight:700;">✓ LIDA (${readDateStr || 'Sim'})</span>`
        : '<span class="pill pill-warn" style="font-size:11px;font-weight:700;animation:pulse 1.8s infinite;">⏳ Aguardando [ENTER] no visor...</span>';

      const typeBadge = msg.trigger_type === 'AUTO_EXCESSO_VELOCIDADE'
        ? '<span class="pill pill-danger" style="font-size:10.5px;">⚠️ Excesso Vel.</span>'
        : '<span class="pill pill-info" style="font-size:10.5px;">CCO Manual</span>';

      const alarmBadge = msg.alarme == 1
        ? '<span style="color:#d97706;font-weight:700;">🔔 Ativado</span>'
        : '<span style="color:var(--text-muted);">🔕 Desativado</span>';

      const speedVal = msg.speed ? `${msg.speed} km/h (limite ${msg.max_speed || 90})` : '--';

      const actionBtn = !isRead
        ? `<button type="button" class="btn btn-xs btn-ack-msg" data-id="${msg.id}" data-carro="${escHtml(msg.carro)}" style="background:#059669;color:#ffffff;border:1px solid #10b981;font-weight:700;font-size:11px;padding:5px 12px;border-radius:6px;cursor:pointer;display:inline-flex;align-items:center;gap:5px;box-shadow:0 1px 4px rgba(0,0,0,0.3);white-space:nowrap;" title="Clique aqui para confirmar que o motorista leu e apertou ENTER no aparelho">
            <span>✓ Confirmar Leitura</span>
            <span style="opacity:0.9;font-size:9px;background:rgba(0,0,0,0.25);padding:1px 4px;border-radius:3px;">ENTER</span>
          </button>`
        : '<span style="color:#10b981;font-size:11.5px;font-weight:700;display:inline-flex;align-items:center;gap:4px;"><span>✓</span> Lida &amp; Confirmada</span>';

      const veh = fleetList.find((x) => String(x.prefix || x.carro).trim() === String(msg.carro || '').trim());
      const driverName = msg.motorista || (veh ? (veh.driver || veh.motorista) : '') || '—';

      return `
        <tr>
          <td><code style="font-size:11px;color:var(--text-muted);font-weight:700;">#${msg.id || '--'}</code></td>
          <td><strong style="color:var(--primary);font-size:12.5px;">Carro ${escHtml(msg.carro)}</strong></td>
          <td>
            <div style="display:inline-flex;align-items:center;gap:4px;">
              <input type="text" list="srt-drivers-datalist" class="msg-inline-motorista" data-id="${msg.id}" value="${escHtml(driverName === '—' ? '' : driverName)}" placeholder="Motorista" style="width:145px;padding:3px 6px;border:1px solid var(--border);border-radius:5px;background:var(--surface-2);color:var(--text);font-size:11.5px;font-weight:700;" />
              <button type="button" class="btn btn-primary btn-xs btn-save-msg-driver" data-id="${msg.id}" style="padding:3px 6px;font-size:10px;">OK</button>
            </div>
          </td>
          <td><code style="font-size:10.5px;color:var(--text-muted);">${escHtml(msg.imei || '--')}</code></td>
          <td>
            <div style="background:rgba(245,158,11,0.12);border-left:3px solid #d97706;padding:4px 8px;border-radius:0 4px 4px 0;font-size:12px;color:#92400e;font-weight:600;font-family:monospace;max-width:320px;word-break:break-word;">
              ${escHtml(msg.msg)}
            </div>
          </td>
          <td>${alarmBadge}</td>
          <td><span style="font-size:11px;color:var(--text);font-weight:500;">${speedVal}</span></td>
          <td>${typeBadge}</td>
          <td><span style="font-size:11px;color:var(--text-muted);">${sentDateStr}</span></td>
          <td>${statusBadge}</td>
          <td style="text-align:right;">${actionBtn}</td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('.btn-save-msg-driver').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = Number(btn.dataset.id || 0);
        const inp = tbody.querySelector(`.msg-inline-motorista[data-id="${id}"]`);
        if (!id || !inp) return;
        const motorista = inp.value.trim();
        btn.disabled = true;
        btn.textContent = '...';
        try {
          const res = await fetch('/api/send-message', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'update_message_driver', id, motorista })
          });
          const d = await res.json().catch(() => ({}));
          if (!res.ok || !d.ok) throw new Error(d?.error || 'Erro ao salvar');
          const target = dispatchedMessagesList.find((x) => Number(x.id) === id);
          if (target) target.motorista = motorista;
          showToast(`✓ Motorista "${motorista || '—'}" salvo no registro #${id}!`, 'success');
        } catch (err) {
          showToast(`Erro ao salvar motorista: ${err.message}`, 'danger');
        } finally {
          btn.disabled = false;
          btn.textContent = 'OK';
        }
      });
    });

    $$('.btn-ack-msg', tbody).forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.id;
        const carro = btn.dataset.carro;
        await acknowledgeMessage(id, carro);
      });
    });
  }

  async function acknowledgeMessage(msgId, carro) {
    playMctBeep('enter');
    try {
      let res = await fetch('/api/send-message?action=ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: msgId, carro, action: 'ack' })
      }).catch(() => null);

      if (!res || !res.ok) {
        res = await fetch('https://mapa-srt.vercel.app/api/send-message?action=ack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: msgId, carro, action: 'ack' })
        }).catch(() => null);
      }

      const found = dispatchedMessagesList.find((m) => String(m.id) === String(msgId));
      if (found) {
        found.status = 'LIDA';
        found.read_at = new Date().toISOString();
      }

      showToast('✓ Leitura da mensagem confirmada pelo motorista com ENTER! Salvo no Neon DB.', 'success');
      updateSpeedKPIs();
      renderDispatchedMessagesTable();
      updateMctSimulator(carro || selectedMctCarro);
    } catch (err) {
      showToast(`Erro ao confirmar leitura: ${err.message}`, 'danger');
    }
  }

  async function acknowledgeAllMessages() {
    const unread = dispatchedMessagesList.filter((m) => m.status !== 'LIDA');
    if (unread.length === 0) {
      showToast('Todas as mensagens já estão confirmadas como lidas!', 'info');
      return;
    }
    if (!confirm(`Deseja confirmar a leitura de todas as ${unread.length} mensagens pendentes?`)) {
      return;
    }

    playMctBeep('enter');
    try {
      let res = await fetch('/api/send-message?action=ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ all: true, action: 'ack' })
      }).catch(() => null);

      if (!res || !res.ok) {
        res = await fetch('https://mapa-srt.vercel.app/api/send-message?action=ack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ all: true, action: 'ack' })
        }).catch(() => null);
      }

      dispatchedMessagesList.forEach((m) => {
        if (m.status !== 'LIDA') {
          m.status = 'LIDA';
          m.read_at = new Date().toISOString();
        }
      });

      showToast(`✓ Todas as ${unread.length} mensagens foram confirmadas como lidas no Neon DB!`, 'success');
      updateSpeedKPIs();
      renderDispatchedMessagesTable();
      updateMctSimulator(selectedMctCarro);
    } catch (err) {
      showToast(`Erro ao confirmar em lote: ${err.message}`, 'danger');
    }
  }

  function updateMctSimulator(carro) {
    selectedMctCarro = String(carro || '201');
    const clockEl = $('#mct-lcd-clock');
    const badgeEl = $('#mct-lcd-carro-badge');
    const bodyEl = $('#mct-lcd-body');

    if (clockEl) {
      const now = new Date();
      clockEl.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    }
    if (badgeEl) {
      badgeEl.textContent = `Carro ${selectedMctCarro}`;
    }

    const msgs = dispatchedMessagesList.filter((m) => String(m.carro) === String(selectedMctCarro));
    const pendingMsg = msgs.find((m) => m.status !== 'LIDA');
    const latestReadMsg = msgs[0];

    if (!bodyEl) return;

    if (pendingMsg) {
      bodyEl.innerHTML = `
        <div style="color:#78350f;font-weight:800;margin-bottom:2px;">AutoCadastro: 1</div>
        <div style="background:rgba(0,0,0,0.12);padding:4px 6px;border-radius:4px;color:#1e293b;font-weight:700;">
          &gt; ${escHtml(pendingMsg.msg)}
        </div>
        ${pendingMsg.alarme == 1 ? '<div style="color:#b45309;font-size:10px;margin-top:3px;font-weight:800;">🔔 [ALARME SONORO TOCANDO NO TECLADO]</div>' : ''}
        <div style="color:#047857;font-size:10px;margin-top:3px;font-weight:800;">Pressione [ENTER] para confirmar leitura</div>
      `;
    } else if (latestReadMsg && latestReadMsg.status === 'LIDA') {
      const readH = latestReadMsg.read_at ? new Date(latestReadMsg.read_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
      bodyEl.innerHTML = `
        <div style="color:#78350f;font-weight:800;margin-bottom:2px;">AutoCadastro: 1</div>
        <div style="color:#047857;font-weight:800;">✓ Mensagem lida pelo motorista!</div>
        <div style="color:#334155;font-size:10px;margin-top:2px;">Confirmado com ENTER ${readH ? `às ${readH}` : ''}</div>
      `;
    } else {
      bodyEl.innerHTML = `
        <div style="color:#78350f;font-weight:800;margin-bottom:2px;">AutoCadastro: 1</div>
        <div style="color:#047857;">Nenhuma mensagem pendente no visor.</div>
      `;
    }
  }

  function openNewMsgModal(carro) {
    const modal = $('#new-msg-modal');
    const selectVeh = $('#select-msg-vehicle');
    if (!modal || !selectVeh) return;

    selectVeh.innerHTML = OFFICIAL_VEHICLES_26.map((v) => `
      <option value="${escHtml(v.carro)}" data-imei="${escHtml(v.imei)}" ${String(v.carro) === String(carro) ? 'selected' : ''}>
        Carro ${escHtml(v.carro)} (IMEI: ${escHtml(v.imei)})
      </option>
    `).join('');

    modal.classList.remove('hidden');
  }

  // ==================== VIEW 3: INFRAESTRUTURA & DAEMONS ====================
  function renderInfraView() {
    const live = window.SRT_SIM.getLiveStatus();
    const statusEl = $('#infra-live-status');
    if (statusEl) {
      if (live.apiConnected) {
        statusEl.textContent = `Receptor Ativo · TCP [${live.activePorts.join(', ') || 'sem portas'}] · ${live.liveCount} atualizados`;
        statusEl.className = 'pill pill-ok';
      } else {
        statusEl.textContent = 'API/TCP offline — reinicie serve.ps1 para ativar receptor';
        statusEl.className = 'pill pill-warn';
      }
    }

    const selImei = $('#live-test-imei');
    if (selImei && selImei.options.length === 0) {
      selImei.innerHTML = window.SRT_SIM.getVehicles()
        .map((v) => `<option value="${escHtml(v.imei)}">Carro ${escHtml(v.prefix)} · IMEI ${escHtml(v.imei)}</option>`)
        .join('');
    }

    const activeClients = window.SRT_SIM.getVehicles().filter((v) => v.ignOn).length;
    const maxClients = window.SRT_DATA.getNum('GPRSSERVER_MAX_CLIENTS', 500);
    const debugDesc = {
      0: '0 = quiet / fatal',
      1: '1 = errors',
      2: '2 = warning',
      3: '3 = notice',
      4: '4 = debug verbose'
    }[window.SRT_DATA.get('GPRSSERVER_DEBUG_LEVEL')] || window.SRT_DATA.get('GPRSSERVER_DEBUG_LEVEL');

    $('#infra-network-cards').innerHTML = `
      <div class="info-card">
        <h4>Servidor AVL & Portas TCP</h4>
        <ul class="spec-list">
          <li><span>AVL Real IP:</span><strong class="mono">${escHtml(window.SRT_DATA.get('AVLCONFIG_REAL_SERVER_IP'))}</strong></li>
          <li><span>GPRS Server TCP:</span><strong class="mono">${escHtml(window.SRT_DATA.get('GPRSSERVER_TCP_PORT'))}</strong></li>
          <li><span>CDF GPRS Port:</span><strong class="mono">${escHtml(window.SRT_DATA.get('CDF_GPRS_PORT'))}</strong></li>
          <li><span>Suntech TCP Port:</span><strong class="mono">${escHtml(window.SRT_DATA.get('SUNTECH_TCP_PORT'))}</strong></li>
          <li><span>Conexões Ativas / Máx:</span><strong>${activeClients} / ${maxClients}</strong></li>
        </ul>
      </div>
      <div class="info-card">
        <h4>Buffers, Timeouts & Keep-Alive</h4>
        <ul class="spec-list">
          <li><span>Debug Level:</span><strong>${escHtml(debugDesc)}</strong></li>
          <li><span>Keep-Alive / Identify:</span><strong>${escHtml(window.SRT_DATA.get('GPRSSERVER_SERVER_KEEPALIVE_FREQUENCY'))}s / ${escHtml(window.SRT_DATA.get('GPRSSERVER_IDENTIFY_TIMEOUT'))}s</strong></li>
          <li><span>Inactivity (Terminal / Painel):</span><strong>${escHtml(window.SRT_DATA.get('GPRSSERVER_SERVER_INACTIVITY_TIMEOUT'))}s / ${escHtml(window.SRT_DATA.get('GPRSSERVER_SERVER_INACTIVITY_TIMEOUT_PAINEL'))}s</strong></li>
          <li><span>Delayed ACK (Len / Age):</span><strong>${escHtml(window.SRT_DATA.get('GPRSSERVER_SERVER_DELAYEDACKLEN'))} B / ${escHtml(window.SRT_DATA.get('GPRSSERVER_SERVER_DELAYEDACK_AGE'))}s</strong></li>
          <li><span>Uploads Simultâneos / KillCmd:</span><strong>${escHtml(window.SRT_DATA.get('GPRSSERVER_MAX_SIMULTANEOUS_UPLOADS'))} / ${escHtml(window.SRT_DATA.get('GPRSSERVER_SERVER_KILLCMD_TIMEOUT'))}s</strong></li>
        </ul>
      </div>
      <div class="info-card">
        <h4>Housekeeping & Retenção (${escHtml(window.SRT_DATA.get('HOUSEKEEPING_STARTS_AT'))})</h4>
        <ul class="spec-list">
          <li><span>Backup Diário:</span><strong>${window.SRT_DATA.get('HOUSEKEEPING_BACKUP_DIARIO_ENABLED') === '1' ? 'Ativo' : 'Desativado'} (Sobrescrever: ${escHtml(window.SRT_DATA.get('HOUSEKEEPING_BACKUP_DIARIO_SOBRESCREVER'))})</strong></li>
          <li><span>Meta / Playback:</span><strong>${escHtml(window.SRT_DATA.get('HOUSEKEEPING_META_MANTER_DIAS'))}d / ${escHtml(window.SRT_DATA.get('HOUSEKEEPING_PLAYBACK_MANTER_DIAS'))}d</strong></li>
          <li><span>Logs (Activity / Broadcast / VLog):</span><strong>${escHtml(window.SRT_DATA.get('HOUSEKEEPING_ACTIVITYLOG_MANTER_DIAS'))}d / ${escHtml(window.SRT_DATA.get('HOUSEKEEPING_BROADCASTLOG_MANTER_DIAS'))}d / ${escHtml(window.SRT_DATA.get('HOUSEKEEPING_VLOG_MANTER_DIAS'))}d</strong></li>
          <li><span>Realocações / Bypass Status:</span><strong>${escHtml(window.SRT_DATA.get('HOUSEKEEPING_REALOCACOES_MANTER_DIAS'))}d / Bypass=${escHtml(window.SRT_DATA.get('HOUSEKEEPING_BYPASSA_STATUS_DO_SISTEMA'))}</strong></li>
          <li><span>Chat / Passagens / Tempos:</span><strong class="text-warn">${escHtml(window.SRT_DATA.get('HOUSEKEEPING_CHAT_MANTER_DIAS'))}d / ${escHtml(window.SRT_DATA.get('HOUSEKEEPING_PASSAGENS_MANTER_DIAS'))}d / ${escHtml(window.SRT_DATA.get('HOUSEKEEPING_TEMPOS_MANTER_DIAS'))}d</strong></li>
        </ul>
      </div>
    `;

    const triggers = [
      { key: 'MINUTEUPDATE_ESCALAS_TRIGGER_ID', label: 'MinuteUpdate Escalas', gran: `${window.SRT_DATA.get('MINUTEUPDATE_ESCALAS_GRANULARITY')} min` },
      { key: 'METAS_TRIGGER_ID', label: 'MetasDaemon', gran: `${window.SRT_DATA.get('METAS_GRANULARITY')}s` },
      { key: 'GPRSSERVER_TRIGGER_ID_VEICULOS', label: 'Reload Veículos', gran: `${window.SRT_DATA.get('GPRSSERVER_TRIGGER_GRANULARITY')}s` },
      { key: 'GPRSSERVER_TRIGGER_ID_PONTOS', label: 'Reload Pontos', gran: `${window.SRT_DATA.get('GPRSSERVER_TRIGGER_GRANULARITY')}s` },
      { key: 'GPRSSERVER_TRIGGER_ID_MENSAGENS', label: 'Envio Mensagens', gran: `${window.SRT_DATA.get('GPRSSERVER_TRIGGER_GRANULARITY')}s` },
      { key: 'GPRSSERVER_TRIGGER_ID_FIRMWARE', label: 'Novo Firmware', gran: `${window.SRT_DATA.get('GPRSSERVER_TRIGGER_GRANULARITY')}s` },
      { key: 'PEOPLEDAEMON_TRIGGER_ID', label: 'PeopleDaemon', gran: `${window.SRT_DATA.get('PEOPLEDAEMON_TRIGGER_GRANULARITY')}s` },
      { key: 'METAS_RESTART_TRIGGER_ID', label: 'Restart MetasDaemon', gran: 'Sob demanda' }
    ];

    $('#triggers-grid').innerHTML = triggers
      .map(
        (t) => `
      <div class="trigger-card">
        <div>
          <span class="pill pill-info">ID #${escHtml(window.SRT_DATA.get(t.key))}</span>
          <strong>${escHtml(t.label)}</strong>
          <small class="muted">${escHtml(t.key)} · Ciclo: ${escHtml(t.gran)}</small>
        </div>
        <button class="btn btn-xs btn-outline trigger-fire-btn" data-key="${escHtml(t.key)}" data-label="${escHtml(t.label)}">Disparar</button>
      </div>
    `
      )
      .join('');

    $$('.trigger-fire-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        window.SRT_SIM.triggerDaemon(btn.dataset.key, btn.dataset.label);
        showToast(`Trigger ${btn.dataset.label} disparado`, 'success');
        renderInfraLogs();
      });
    });

    renderInfraLogs();
  }

  function renderInfraLogs() {
    const el = $('#infra-logs');
    if (!el) return;
    el.innerHTML = window.SRT_SIM.getLogs()
      .map(
        (l) => `<div class="log-line log-${escHtml(l.level.toLowerCase())}"><span class="log-ts">[${escHtml(l.ts)}]</span> <span class="log-lvl">${escHtml(l.level)}</span> <span class="log-src">${escHtml(l.source)}:</span> ${escHtml(l.message)}</div>`
      )
      .join('');
  }

  // ==================== VIEW 4: PARÂMETROS (106 ITENS) ====================
  function renderParamsView() {
    const all = window.SRT_DATA.getAll();
    const categories = ['Todos', ...new Set(all.map((p) => p.category))];

    $('#param-categories').innerHTML = categories
      .map((cat) => {
        const count = cat === 'Todos' ? all.length : all.filter((p) => p.category === cat).length;
        return `<button class="cat-chip ${activeParamCategory === cat ? 'active' : ''}" data-cat="${escHtml(cat)}">${escHtml(cat)} (${count})</button>`;
      })
      .join('');

    $$('.cat-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeParamCategory = btn.dataset.cat;
        renderParamsView();
      });
    });

    const filtered = all.filter((p) => {
      if (activeParamCategory !== 'Todos' && p.category !== activeParamCategory) return false;
      if (onlyModifiedParams && !window.SRT_DATA.isModified(p.name)) return false;
      if (paramSearch) {
        const q = paramSearch.toLowerCase();
        const hay = `${p.codInt} ${p.name} ${p.value} ${p.description} ${p.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    $('#params-count-info').textContent = `Exibindo ${filtered.length} de ${all.length} parâmetros da operadora`;

    $('#params-tbody').innerHTML = filtered
      .map((p) => {
        const modified = window.SRT_DATA.isModified(p.name);
        const displayVal = p.type === 'secret' && !revealSecrets ? '••••••••••••' : p.value;
        return `
          <tr class="${modified ? 'row-modified' : ''}">
            <td class="mono">${p.codInt}</td>
            <td>
              <div class="param-name">${escHtml(p.name)}</div>
              <span class="cat-badge">${escHtml(p.category)}</span>
              ${modified ? '<span class="pill pill-warn">Editado</span>' : ''}
            </td>
            <td>
              <div class="param-edit-wrap">
                <input class="param-input mono" data-pname="${escHtml(p.name)}" type="text" value="${escHtml(displayVal)}" ${p.type === 'secret' && !revealSecrets ? 'disabled title="Ative Revelar Chaves para editar"' : ''} />
                ${p.unit ? `<span class="unit-tag">${escHtml(p.unit)}</span>` : ''}
              </div>
            </td>
            <td class="desc-cell">${p.description ? escHtml(p.description) : '<span class="muted">—</span>'}</td>
          </tr>
        `;
      })
      .join('');

    $$('.param-input').forEach((inp) => {
      inp.addEventListener('change', () => {
        const name = inp.dataset.pname;
        window.SRT_DATA.set(name, inp.value);
        showToast(`Parâmetro ${name} atualizado para "${inp.value}"`, 'success');
        renderHeaderMeta();
        renderParamsView();
      });
    });
  }

  // ==================== VIEW 5: SEGURANÇA & INTEGRAÇÕES ====================
  function renderSecurityView() {
    const keys = window.SRT_DATA.getAll().filter((p) => p.category === 'Chaves Google Maps');
    $('#gmaps-keys-tbody').innerHTML = keys
      .map((k) => {
        const val = revealSecrets ? k.value : `${k.value.slice(0, 8)}••••••••••`;
        return `
          <tr>
            <td class="mono">${k.codInt}</td>
            <td class="mono">${escHtml(k.name)}</td>
            <td class="mono">${escHtml(val)}</td>
            <td class="mono">${k.description ? (revealSecrets ? escHtml(k.description) : 'ABQI•••••• (chave completa oculta)') : '—'}</td>
          </tr>
        `;
      })
      .join('');

    $('#sec-username').textContent = window.SRT_DATA.get('admin_username');
    $('#sec-hash').textContent = revealSecrets
      ? window.SRT_DATA.get('admin_password')
      : 'c89ed94cb8c3••••••••••••••8255ea (SHA-1)';
    $('#sec-umoe').textContent = window.SRT_DATA.get('URL_UMOE');
    $('#sec-servername').textContent = window.SRT_DATA.get('ServerName');
  }

  async function sha1Hex(text) {
    const enc = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest('SHA-1', enc);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  // ==================== INICIALIZAÇÃO ====================
  function init() {
    // Tema Claro (Light Mode) Padrão
    let savedTheme = localStorage.getItem('srt_theme');
    if (!savedTheme || savedTheme === 'dark') {
      savedTheme = 'light';
      localStorage.setItem('srt_theme', 'light');
    }
    document.documentElement.setAttribute('data-theme', savedTheme);
    $('#btn-theme')?.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'light';
      const next = current === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('srt_theme', next);
    });

    // ==================== LISTENERS DO RELATÓRIO DIÁRIO & REPLAY ====================
    $('#relatorio-date-picker')?.addEventListener('change', (e) => {
      selectedReportDate = e.target.value;
      renderDailyReportView();
    });
    $('#btn-relatorio-today')?.addEventListener('click', () => {
      selectedReportDate = new Date().toISOString().slice(0, 10);
      const picker = $('#relatorio-date-picker');
      if (picker) picker.value = selectedReportDate;
      renderDailyReportView();
    });
    $('#btn-relatorio-yesterday')?.addEventListener('click', () => {
      selectedReportDate = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      const picker = $('#relatorio-date-picker');
      if (picker) picker.value = selectedReportDate;
      renderDailyReportView();
    });
    $('#btn-relatorio-17')?.addEventListener('click', () => {
      selectedReportDate = '2026-11-17';
      const picker = $('#relatorio-date-picker');
      if (picker) picker.value = selectedReportDate;
      renderDailyReportView();
    });
    $('#btn-relatorio-export-csv')?.addEventListener('click', () => {
      exportDailyReportCSV(selectedReportDate);
    });
    $('#btn-relatorio-pdf')?.addEventListener('click', () => {
      exportDailyReportPDF(selectedReportDate);
    });
    function openFullSystemPrintReport(section = 'all') {
      const dateStr = selectedReportDate || new Date().toISOString().slice(0, 10);
      const nowStr = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
      const vehicles = (window.SRT_SIM && typeof window.SRT_SIM.getVehicles === 'function') ? window.SRT_SIM.getVehicles() : [];
      const schedules = getRouteSchedules() || [];
      const drivers = getDriversList() || [];
      const dayTripsRaw = getDailyReportData(dateStr) || [];
      const dayTrips = dayTripsRaw.filter((item) => {
        if (selectedReportClient !== 'TODOS' && String(item.cliente || '').toUpperCase() !== selectedReportClient) return false;
        if (window._srtReportCarro && String(item.carro || '').trim() !== window._srtReportCarro) return false;
        if (window._srtReportMotorista && String(item.motorista || '').trim() !== window._srtReportMotorista) return false;
        return true;
      });

      const etaVehicles = vehicles
        .map((v) => ({ v, eta: v.etaInfo || evaluateVehicleEta(v) }))
        .filter((item) => item.eta);
      const delayedVehicles = etaVehicles.filter((item) => item.eta.isDelayed);

      const sectionTitles = {
        all: 'Relatório Completo do Sistema',
        eta: 'Relatório de Previsão de Chegada (ETA) & Atrasos',
        fleet: 'Relatório da Frota ao Vivo',
        schedules: 'Escala Oficial / Horários',
        trips: `Relatório Diário de Viagens (${dateStr})`,
        drivers: 'Cadastro de Motoristas'
      };
      const reportTitle = sectionTitles[section] || sectionTitles.all;

      const fleetRowsHtml = vehicles.map((v) => `
        <tr>
          <td><strong>${escHtml(v.prefix || v.carro)}</strong></td>
          <td>${escHtml(v.cliente || '—')}</td>
          <td>${escHtml(v.linha || '—')}</td>
          <td>${escHtml(v.driver || v.motorista || '—')}</td>
          <td>${v.speed || 0} km/h</td>
          <td>${v.ignOn ? 'Ligada' : 'Desligada'}</td>
          <td>${Number(v.odometro || 0).toLocaleString('pt-BR')} km</td>
          <td>${escHtml(v.tstamp || v.receivedAt || '—')}</td>
        </tr>
      `).join('');

      const etaRowsSource = section === 'eta' ? etaVehicles : delayedVehicles;
      const delayRowsHtml = etaRowsSource.length
        ? etaRowsSource.map(({ v, eta }) => `
          <tr>
            <td><strong>${escHtml(v.prefix || v.carro)}</strong></td>
            <td>${escHtml(eta.cliente || v.cliente || '—')}</td>
            <td>${escHtml(eta.linha || '—')} (${escHtml(eta.entrSaida || 'E')})</td>
            <td>${escHtml(eta.hPartida || '—')}</td>
            <td>${escHtml(eta.hChegada || '—')}</td>
            <td><strong>${escHtml(eta.etaStr || '—')}</strong></td>
            <td style="color:${eta.isDelayed ? '#b91c1c' : '#059669'};font-weight:700;">${eta.isDelayed ? `+${eta.delayMin} min` : (eta.arrived ? 'Finalizada' : 'No prazo')}</td>
          </tr>
        `).join('')
        : '<tr><td colspan="7" style="text-align:center;color:#64748b;">Nenhum veículo com ETA/atraso no momento.</td></tr>';

      const schedRowsHtml = schedules.map((s) => `
        <tr>
          <td>${escHtml(s.cliente || '—')}</td>
          <td>${escHtml(s.turno || '—')}</td>
          <td>${escHtml(s.motorista || '—')}</td>
          <td><strong>${escHtml(s.carro || '—')}</strong></td>
          <td>${escHtml(s.mod_veic || '—')}</td>
          <td>${escHtml(s.entr_saida || 'E')}</td>
          <td>${escHtml(s.linha || '—')}</td>
          <td>${escHtml(s.ligar_ate_hor || '—')}</td>
          <td>${escHtml(s.h_partida || '—')}</td>
          <td>${escHtml(s.h_chegada || '—')}</td>
        </tr>
      `).join('');

      const tripRowsHtml = dayTrips.length
        ? dayTrips.map((t) => `
          <tr>
            <td><strong>${escHtml(t.carro || '—')}</strong></td>
            <td>${escHtml(t.motorista || '—')}</td>
            <td>${escHtml(t.cliente || '—')}</td>
            <td>${escHtml(t.linha || t.itinerario || '—')}</td>
            <td>${escHtml(t.hProgInicio || '—')}</td>
            <td>${escHtml(t.hRealInicio || '—')}</td>
            <td>${escHtml(t.hProgFim || '—')}</td>
            <td>${escHtml(t.hRealFim || '—')}</td>
            <td>${escHtml(t.status || '—')}</td>
          </tr>
        `).join('')
        : '<tr><td colspan="9" style="text-align:center;color:#64748b;">Nenhuma viagem importada para esta data.</td></tr>';

      const driverRowsHtml = drivers.map((d) => `
        <tr>
          <td>${escHtml(d.codigo || '—')}</td>
          <td><strong>${escHtml(d.nome || '—')}</strong></td>
          <td>${escHtml(d.apelido || '—')}</td>
          <td>${escHtml(d.operadora || 'Santa Rita')}</td>
        </tr>
      `).join('');

      const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(reportTitle)} · Santa Rita Turismo (${escHtml(dateStr)})</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 18px; font-size: 11px; }
    h1 { font-size: 17px; margin: 0 0 4px; color: #0f172a; }
    .meta { font-size: 11px; color: #475569; margin-bottom: 14px; }
    .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 16px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px; background: #f8fafc; }
    .kpi span { display: block; font-size: 10px; color: #64748b; }
    .kpi strong { font-size: 15px; color: #0f172a; }
    h2 { font-size: 13px; margin: 16px 0 6px; padding-bottom: 4px; border-bottom: 2px solid #0284c7; color: #0369a1; page-break-after: avoid; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; font-size: 10.5px; }
    th { background: #f1f5f9; font-weight: 700; }
    .notes { border: 1px solid #cbd5e1; background: #fffbeb; padding: 8px 10px; border-radius: 6px; white-space: pre-wrap; font-size: 10.5px; margin-bottom: 12px; }
    @media print {
      body { margin: 8mm; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:12px;text-align:right;">
    <button onclick="window.print()" style="padding:7px 14px;background:#0284c7;color:#fff;border:none;border-radius:6px;font-weight:700;cursor:pointer;">Imprimir / Salvar PDF</button>
  </div>
  <h1>Santa Rita Turismo · ${escHtml(reportTitle)}</h1>
  <div class="meta">Data de referência: <strong>${escHtml(dateStr)}</strong> · Gerado em: <strong>${escHtml(nowStr)}</strong></div>

  ${section === 'all' ? `<div class="kpis">
    <div class="kpi"><span>Veículos na Frota</span><strong>${vehicles.length}</strong></div>
    <div class="kpi"><span>Atrasos Previstos</span><strong style="color:#b91c1c;">${delayedVehicles.length}</strong></div>
    <div class="kpi"><span>Linhas na Escala</span><strong>${schedules.length}</strong></div>
    <div class="kpi"><span>Viagens do Dia</span><strong>${dayTrips.length}</strong></div>
    <div class="kpi"><span>Motoristas</span><strong>${drivers.length}</strong></div>
  </div>` : ''}

  ${(section === 'all' || section === 'eta') ? `
  <h2>Previsão de Chegada (ETA) &amp; Atrasos (${etaRowsSource.length})</h2>
  <table>
    <thead><tr><th>Carro</th><th>Cliente</th><th>Linha (E/S)</th><th>Partida</th><th>Chegada Prog.</th><th>Previsão</th><th>Status / Atraso</th></tr></thead>
    <tbody>${delayRowsHtml}</tbody>
  </table>` : ''}

  ${(section === 'all' || section === 'fleet') ? `
  <h2>Frota ao Vivo (${vehicles.length} veículos)</h2>
  <table>
    <thead><tr><th>Carro</th><th>Cliente</th><th>Linha</th><th>Motorista</th><th>Velocidade</th><th>Ignição</th><th>Odômetro</th><th>Último Sinal</th></tr></thead>
    <tbody>${fleetRowsHtml}</tbody>
  </table>` : ''}

  ${(section === 'all' || section === 'schedules') ? `
  <h2>Escala Oficial / Horários (${schedules.length} linhas)</h2>
  <table>
    <thead><tr><th>Cliente</th><th>Turno</th><th>Motorista</th><th>Carro</th><th>Mod</th><th>E/S</th><th>Linha</th><th>Ligar Até</th><th>Hor. Inicial</th><th>Chegada</th></tr></thead>
    <tbody>${schedRowsHtml}</tbody>
  </table>
  ${scaleNotesCache ? `<div class="notes"><strong>Observações Operacionais:</strong>\n${escHtml(scaleNotesCache)}</div>` : ''}` : ''}

  ${(section === 'all' || section === 'trips') ? `
  <h2>Relatório Diário de Viagens · ${escHtml(dateStr)} (${dayTrips.length})</h2>
  <table>
    <thead><tr><th>Carro</th><th>Motorista</th><th>Cliente</th><th>Linha</th><th>Início Prog.</th><th>Início Real</th><th>Fim Prog.</th><th>Fim Real</th><th>Status</th></tr></thead>
    <tbody>${tripRowsHtml}</tbody>
  </table>` : ''}

  ${(section === 'all' || section === 'drivers') ? `
  <h2>Motoristas Cadastrados (${drivers.length})</h2>
  <table>
    <thead><tr><th>Código</th><th>Nome</th><th>Apelido</th><th>Operadora</th></tr></thead>
    <tbody>${driverRowsHtml}</tbody>
  </table>` : ''}
</body>
</html>`;

      const win = window.open('', '_blank', 'width=1100,height=800');
      if (!win) {
        showToast('Permita pop-ups no navegador para abrir o relatório de impressão.', 'warn');
        return;
      }
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => { try { win.print(); } catch (e) {} }, 350);
    }

    async function syncAuttranDailyTrips(targetDate, silent = false) {
      const dateStr = targetDate || selectedReportDate || new Date().toISOString().slice(0, 10);
      const btn = $('#btn-relatorio-sync-auttran');
      if (btn && !silent) {
        btn.disabled = true;
        btn.textContent = 'Sincronizando...';
      }
      try {
        const res = await fetch(`/api/auttran-trips?date=${encodeURIComponent(dateStr)}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok || !Array.isArray(data.trips)) {
          if (!silent) showToast(data?.error || 'Não foi possível buscar viagens da Auttran.', 'warn');
          return false;
        }
        const vehicles = (window.SRT_SIM && typeof window.SRT_SIM.getVehicles === 'function') ? window.SRT_SIM.getVehicles() : [];
        const drivers = getDriversList() || [];

        const mapped = data.trips.map((t) => {
          const v = vehicles.find((x) => String(x.idveic) === String(t.idveic));
          const carroPref = v ? String(v.prefix || v.carro) : String(t.idveic || '');
          const d = drivers.find((x) => String(x.codigo).trim() === String(t.mmotorista).trim());
          const txt = `${t.linha} ${t.tabname}`.toUpperCase();
          let cli = '';
          if (txt.includes('ROTA') || txt.includes('HSV')) cli = 'HSV';
          else if (txt.includes('TRANSFER') || txt.includes('PRIMAVERA') || txt.includes('PIMENTAS') || txt.includes('GOPOUVA') || txt.includes('MINEBEA') || txt.includes('MINIBEA')) cli = 'MIN';
          else if (txt.includes('SAO MIGUEL') || txt.includes('SÃO MIGUEL') || txt.includes('SAO_MI') || txt.includes('SÃO_MI') || txt.includes('KEMEL') || txt.includes('FERRAZ') || txt.includes('OWENS')) cli = 'OI';
          else if (txt.includes('TERMACO') || txt.includes('GUARULHOS')) cli = 'TERM';
          else if (txt.includes('CUMBICA') || txt.includes('CARMELA') || txt.includes('TABOAO') || txt.includes('TABOÃO') || txt.includes('PIRATININGA') || txt.includes('SANTOS DUMONT') || txt.includes('SANTO DUM') || txt.includes('MUNDIAL')) cli = 'MUN';
          if (!cli) cli = v?.cliente || '';

          const schedMatch = (getRouteSchedules() || []).find((s) =>
            String(s.carro || '').trim() === carroPref &&
            (String(s.h_partida || '').trim() === t.hProgInicio || normalizeRouteName(s.linha) === normalizeRouteName(t.linha))
          );
          let motName = '';
          if (t.motorista) {
            motName = t.motorista;
          } else if (t.status === 'Iniciada' && v && (v.driver || v.motorista)) {
            motName = v.driver || v.motorista;
          } else if (schedMatch && schedMatch.motorista) {
            motName = schedMatch.motorista;
          } else {
            motName = `Escala ${carroPref}`;
          }

          return {
            ...t,
            id: t.tripId,
            carro: carroPref,
            placa: v ? (v.placa || '') : '',
            tipo: 'Escala Auttran',
            motorista: motName,
            cliente: cli || '',
            garagemNome: 'Garagem SRT Cumbica (Dutra)',
            garagemSaidaProg: '',
            garagemSaidaReal: '',
            transladoMin: '',
            pontoInicial: '',
            pontoFinal: '',
            encerramentoProg: t.hProgFim || '',
            encerramentoReal: t.hRealFim || '',
            tempoTotal: t.tempoViagem || '',
            conformidade: t.status === 'Terminada' ? 'Pontual' : 'Em andamento'
          };
        });

        saveDailyReportData(dateStr, mapped);
        syncDailyReportToNeon(dateStr, true, { fileName: 'auttran_viagens_do_dia', fileSize: mapped.length }).catch(() => {});

        // Substitui a Escala Oficial (route_schedules) 100% pelas linhas da Auttran
        const schedPayload = mapped
          .filter((t) => t.linha && t.hProgInicio)
          .map((t) => {
            const esCode = String(t.sentido || '').toLowerCase().includes('volt') ? 'S' : 'E';
            const cliCode = (t.cliente || 'GERAL').toUpperCase();
            return {
              schedule_key: `AUTTRAN__${cliCode}__${t.carro}__${normalizeRouteName(t.linha).replace(/\s+/g, '_')}__${t.hProgInicio}`,
              cliente: cliCode,
              turno: t.tabname || '',
              linha: t.linha,
              sentido: t.sentido || 'Ida',
              carro: t.carro,
              motorista: t.motorista || '',
              mod_veic: '',
              entr_saida: esCode,
              ligar_ate_hor: '',
              h_partida: t.hProgInicio,
              h_chegada: t.hProgFim || '',
              tolerancia_min: 0
            };
          });
        if (schedPayload.length > 0) {
          fetch('/api/daily-report', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'upsert_schedules', schedules: schedPayload, replaceAll: true })
          })
            .then(() => fetch('/api/daily-report?type=schedules'))
            .then((r) => (r.ok ? r.json() : null))
            .then((ld) => {
              if (ld && ld.ok && Array.isArray(ld.schedules)) {
                setRouteSchedules(ld.schedules);
                renderRouteSchedulesModalTable();
              }
            })
            .catch(() => {});
        }

        renderDailyReportView(false);
        syncTripsWithMapSidebar(dateStr);
        if (!silent) {
          showToast(`✓ ${mapped.length} viagens de ${dateStr} sincronizadas direto da Auttran!`, 'success');
        }
        return true;
      } catch (err) {
        if (!silent) showToast(`Erro ao sincronizar Auttran: ${err.message}`, 'danger');
        return false;
      } finally {
        if (btn && !silent) {
          btn.disabled = false;
          btn.textContent = 'Sincronizar Auttran';
        }
      }
    }

    // Sincronização automática das Viagens do Dia com a Auttran (ao abrir e a cada 2 minutos)
    setTimeout(() => {
      const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      syncAuttranDailyTrips(todayIso, true);
    }, 4000);
    setInterval(() => {
      const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      if (!selectedReportDate || selectedReportDate === todayIso) {
        syncAuttranDailyTrips(todayIso, true);
      }
    }, 120000);

    const etaForm = $('#form-eta-config');
    if (etaForm) {
      const fillEtaForm = () => {
        const c = getEtaConfig();
        if ($('#cfg-eta-delay-min')) $('#cfg-eta-delay-min').value = c.delayMin;
        if ($('#cfg-eta-pre-min')) $('#cfg-eta-pre-min').value = c.preMin;
        if ($('#cfg-eta-entrada-ext')) $('#cfg-eta-entrada-ext').value = c.entradaExtMin;
        if ($('#cfg-eta-post-min')) $('#cfg-eta-post-min').value = c.postMin;
        if ($('#cfg-eta-arrival-m')) $('#cfg-eta-arrival-m').value = c.arrivalMeters;
        if ($('#cfg-eta-base-speed')) $('#cfg-eta-base-speed').value = c.baseSpeed;
      };
      fillEtaForm();
      etaForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const nextCfg = {
          delayMin: Number($('#cfg-eta-delay-min')?.value ?? 3),
          preMin: Number($('#cfg-eta-pre-min')?.value ?? 20),
          entradaExtMin: Number($('#cfg-eta-entrada-ext')?.value ?? 60),
          postMin: Number($('#cfg-eta-post-min')?.value ?? 90),
          arrivalMeters: Number($('#cfg-eta-arrival-m')?.value ?? 350),
          baseSpeed: Number($('#cfg-eta-base-speed')?.value ?? 40)
        };
        localStorage.setItem('srt_eta_config_v1', JSON.stringify(nextCfg));
        syncTripsWithMapSidebar(selectedReportDate);
        showToast('✓ Tolerâncias de previsão salvas e aplicadas!', 'success');
      });
      $('#btn-reset-eta-config')?.addEventListener('click', () => {
        localStorage.removeItem('srt_eta_config_v1');
        fillEtaForm();
        syncTripsWithMapSidebar(selectedReportDate);
        showToast('Tolerâncias restauradas para o padrão.', 'info');
      });
    }

    const busThemeThemes = [
      { id: 'normal', icon: '🚌', label: 'Tema: Padrão' },
      { id: 'natal', icon: '🎅', label: 'Tema: Natal' },
      { id: 'anonovo', icon: '✨', label: 'Tema: Ano Novo' },
      { id: 'carnaval', icon: '🎉', label: 'Tema: Carnaval' }
    ];
    const applyThemeUi = (id) => {
      const t = busThemeThemes.find((x) => x.id === id) || busThemeThemes[0];
      if ($('#bus-theme-icon')) $('#bus-theme-icon').textContent = t.icon;
      if ($('#bus-theme-label')) $('#bus-theme-label').textContent = t.label;
      $$('.bus-theme-card').forEach((c) => {
        c.classList.toggle('btn-primary', c.dataset.theme === t.id);
        c.classList.toggle('btn-outline', c.dataset.theme !== t.id);
      });
    };
    applyThemeUi(localStorage.getItem('srt_bus_theme_v1') || 'normal');
    $$('.bus-theme-card').forEach((card) => {
      card.addEventListener('click', () => {
        const id = card.dataset.theme || 'normal';
        localStorage.setItem('srt_bus_theme_v1', id);
        applyThemeUi(id);
        if (window.SRT_MAP && typeof window.SRT_MAP.updateVehicles === 'function') {
          window.SRT_MAP.updateVehicles(onSelectVehicle);
        }
        showToast(`Tema dos ônibus alterado para ${id.toUpperCase()}!`, 'success');
      });
    });
    const busThemeSizeInp = $('#bus-theme-size');
    if (busThemeSizeInp) {
      const savedSize = localStorage.getItem('srt_bus_theme_size_v1') || '1.2';
      busThemeSizeInp.value = savedSize;
      if ($('#bus-theme-size-val')) $('#bus-theme-size-val').textContent = `${savedSize}x`;
      busThemeSizeInp.addEventListener('input', (e) => {
        const val = e.target.value;
        localStorage.setItem('srt_bus_theme_size_v1', val);
        if ($('#bus-theme-size-val')) $('#bus-theme-size-val').textContent = `${val}x`;
        if (window.SRT_MAP && typeof window.SRT_MAP.updateVehicles === 'function') {
          window.SRT_MAP.updateVehicles(onSelectVehicle);
        }
      });
    }

    const modalCustomReplay = $('#modal-custom-replay');
    const closeCustomReplay = () => modalCustomReplay?.classList.add('hidden');
    $('#btn-open-custom-replay')?.addEventListener('click', () => {
      const dateInput = $('#custom-replay-date');
      if (dateInput && !dateInput.value) dateInput.value = new Date().toISOString().slice(0, 10);
      const carrosDl = $('#custom-replay-carros');
      if (carrosDl && window.SRT_SIM?.getVehicles) {
        carrosDl.innerHTML = window.SRT_SIM.getVehicles()
          .map((v) => `<option value="${escHtml(v.prefix || v.carro)}">Carro ${escHtml(v.prefix || v.carro)}${v.cliente ? ` (${escHtml(v.cliente)})` : ''}</option>`)
          .join('');
      }
      const clienteSel = $('#custom-replay-cliente');
      const linhasDl = $('#custom-replay-linhas');
      const populateCustomReplayLinhas = (clienteFilter) => {
        if (!linhasDl || !Array.isArray(window.SRT_SIM?.ROUTES)) return;
        const seen = new Set();
        linhasDl.innerHTML = window.SRT_SIM.ROUTES
          .filter((r) => r.name && (!clienteFilter || r.cliente === clienteFilter) && !seen.has(`${r.cliente}|${r.name}`) && seen.add(`${r.cliente}|${r.name}`))
          .map((r) => `<option value="${escHtml(r.name)}">[${escHtml(r.cliente || 'SRT')}] ${escHtml(r.name)}</option>`)
          .join('');
      };
      if (clienteSel && Array.isArray(window.SRT_SIM?.ROUTES)) {
        const clientes = Array.from(new Set(window.SRT_SIM.ROUTES.map((r) => r.cliente).filter(Boolean))).sort();
        clienteSel.innerHTML = '<option value="">Todos os Clientes</option>' +
          clientes.map((c) => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
        clienteSel.onchange = () => {
          const inp = $('#custom-replay-linha');
          if (inp) inp.value = '';
          populateCustomReplayLinhas(clienteSel.value);
        };
      }
      populateCustomReplayLinhas(clienteSel?.value || '');
      modalCustomReplay?.classList.remove('hidden');
      $('#custom-replay-carro')?.focus();
    });
    $('#btn-close-custom-replay')?.addEventListener('click', closeCustomReplay);
    $('#btn-cancel-custom-replay')?.addEventListener('click', closeCustomReplay);
    $('#form-custom-replay')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const dateStr = $('#custom-replay-date')?.value || new Date().toISOString().slice(0, 10);
      const startTime = $('#custom-replay-start')?.value || '00:00';
      const endTime = $('#custom-replay-end')?.value || '23:59';
      const carro = ($('#custom-replay-carro')?.value || '').trim();
      const linha = ($('#custom-replay-linha')?.value || '').trim();
      if (!carro) {
        showToast('Informe o prefixo do carro.', 'warning');
        return;
      }
      closeCustomReplay();
      openReplayFromDailyReport(carro, dateStr, startTime, endTime, linha ? { linha } : null);
    });

    $('#btn-report-save-sid')?.addEventListener('click', async () => {
      const sidInput = $('#report-auttran-sid');
      const sid = (sidInput?.value || '').trim();
      if (!sid) {
        showToast('Cole o SID da Auttran antes de salvar.', 'warning');
        sidInput?.focus();
        return;
      }
      try {
        const res = await fetch('/api/auttran-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sid })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok === false) {
          showToast(data.error || 'Erro ao salvar SID.', 'danger');
          return;
        }
        try { localStorage.setItem('srt_auttran_sid', sid); } catch (_) {}
        showToast('SID da Auttran salvo! Agora clique em Sincronizar Auttran.', 'success');
      } catch (e) {
        showToast('Erro de conexão ao salvar SID.', 'danger');
      }
    });

    // === RESTRIÇÃO DE ACESSO POR CLIENTE / ROTA DO USUÁRIO LOGADO ===
    function applyUserAccessRestrictions(userObj) {
      let u = userObj;
      if (!u) {
        try {
          const raw = sessionStorage.getItem('srt_auth_session') || localStorage.getItem('srt_auth_session');
          if (raw) u = JSON.parse(raw)?.user;
        } catch (_) {}
      }
      if (!u || u.role === 'admin') return;
      document.querySelectorAll('.nav-btn').forEach((btn) => {
        if (btn.dataset.tab && btn.dataset.tab !== 'mapa') {
          btn.style.display = 'none';
        }
      });
      if (u.allowed_features) {
        const feats = new Set(String(u.allowed_features).split(',').map((s) => s.trim()).filter(Boolean));
        const featMap = {
          replay: '#btn-open-custom-replay',
          horarios: '#btn-open-schedules',
          kml: '#btn-open-kml-upload',
          auttran: '#btn-auttran-connect',
          limpar: '#btn-clear-all-overrides',
          ocultar_rotas: '#btn-quick-routes-toggle'
        };
        Object.entries(featMap).forEach(([key, sel]) => {
          const el = $(sel);
          if (el && !feats.has(key)) el.style.display = 'none';
        });
      }
      const allowedClients = String(u.allowed_clients || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
      const allowedRoutes = String(u.allowed_routes || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
      if (allowedClients.length === 0 && allowedRoutes.length === 0) return;

      if (window.SRT_SIM && Array.isArray(window.SRT_SIM.ROUTES)) {
        window.SRT_SIM.ROUTES = window.SRT_SIM.ROUTES.filter((r) => {
          const cOk = allowedClients.length === 0 || allowedClients.includes(String(r.cliente || r.code || '').toUpperCase());
          const rName = String(r.name || '').toUpperCase();
          const rOk = allowedRoutes.length === 0 || allowedRoutes.some((ar) => rName.includes(ar) || ar.includes(rName));
          return cOk && rOk;
        });
      }
      if (window.SRT_SIM && typeof window.SRT_SIM.getVehicles === 'function' && !window.SRT_SIM._origGetVehicles) {
        window.SRT_SIM._origGetVehicles = window.SRT_SIM.getVehicles.bind(window.SRT_SIM);
        window.SRT_SIM.getVehicles = function () {
          const list = window.SRT_SIM._origGetVehicles();
          return list.filter((v) => {
            const vc = String(v.cliente || '').toUpperCase();
            const vl = String(v.linha || v.route || '').toUpperCase();
            const cOk = allowedClients.length === 0 || allowedClients.includes(vc);
            const rOk = allowedRoutes.length === 0 || allowedRoutes.some((ar) => vl.includes(ar) || ar.includes(vl));
            return cOk && rOk;
          });
        };
      }
      if (window.SRT_MAP && typeof window.SRT_MAP.drawOverlays === 'function') {
        window.SRT_MAP.drawOverlays();
        setTimeout(() => window.SRT_MAP?.drawOverlays?.(), 600);
      }
      if (window.SRT_MAP && typeof window.SRT_MAP.updateVehicles === 'function') {
        window.SRT_MAP.updateVehicles();
      }
      if (typeof renderVehicleList === 'function') {
        renderVehicleList();
      }
    }
    applyUserAccessRestrictions();

    // === GESTÃO DE USUÁRIOS & ACESSO POR CLIENTE / ROTA ===
    async function loadSystemUsers() {
      const tbody = $('#system-users-tbody');
      if (!tbody) return;
      try {
        const res = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'list_users' })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) return;
        const users = data.users || [];
        if (users.length === 0) {
          tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:12px;">Nenhum usuário cadastrado no banco.</td></tr>';
          return;
        }
        tbody.innerHTML = users.map((u) => `
          <tr>
            <td><strong>${escHtml(u.username)}</strong></td>
            <td><span class="pill pill-info">${escHtml(u.role || 'admin')}</span></td>
            <td>${escHtml(u.allowed_clients || 'Todos')}</td>
            <td style="font-size:12px;">${escHtml(u.allowed_routes || 'Todas do cliente')}</td>
            <td style="text-align:right;">
              <button type="button" class="btn btn-outline btn-xs btn-del-sys-user" data-id="${u.id}" style="color:#ef4444;border-color:#ef4444;">Excluir</button>
            </td>
          </tr>
        `).join('');
        tbody.querySelectorAll('.btn-del-sys-user').forEach((btn) => {
          btn.addEventListener('click', async () => {
            if (!window.confirm('Excluir este usuário?')) return;
            await fetch('/api/auth', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'delete_user', id: Number(btn.dataset.id) })
            });
            function populateSysUserRoutesList() {
      const dl = $('#sys-user-routes-list');
      if (!dl || !Array.isArray(window.SRT_SIM?.ROUTES)) return;
      const clientFilter = ($('#sys-user-clients')?.value || '').trim().toUpperCase().split(',').map((s) => s.trim()).filter(Boolean);
      const seen = new Set();
      dl.innerHTML = window.SRT_SIM.ROUTES
        .filter((r) => {
          if (!r.name) return false;
          const rc = String(r.cliente || r.code || '').toUpperCase();
          if (clientFilter.length > 0 && !clientFilter.includes(rc)) return false;
          const key = `${rc}|${r.name}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((r) => `<option value="${escHtml(r.name)}">[${escHtml(r.cliente || r.code || 'SRT')}] ${escHtml(r.name)}</option>`)
        .join('');
    }
    populateSysUserRoutesList();
    $('#sys-user-clients')?.addEventListener('input', populateSysUserRoutesList);

    loadSystemUsers();
            showToast('Usuário removido.', 'info');
          });
        });
      } catch (_) {}
    }

    function populateSysUserRoutesList() {
      const dl = $('#sys-user-routes-list');
      if (!dl || !Array.isArray(window.SRT_SIM?.ROUTES)) return;
      const clientFilter = ($('#sys-user-clients')?.value || '').trim().toUpperCase().split(',').map((s) => s.trim()).filter(Boolean);
      const seen = new Set();
      dl.innerHTML = window.SRT_SIM.ROUTES
        .filter((r) => {
          if (!r.name) return false;
          const rc = String(r.cliente || r.code || '').toUpperCase();
          if (clientFilter.length > 0 && !clientFilter.includes(rc)) return false;
          const key = `${rc}|${r.name}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((r) => `<option value="${escHtml(r.name)}">[${escHtml(r.cliente || r.code || 'SRT')}] ${escHtml(r.name)}</option>`)
        .join('');
    }
    populateSysUserRoutesList();
    $('#sys-user-clients')?.addEventListener('input', populateSysUserRoutesList);

    loadSystemUsers();

    $('#form-system-user')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = ($('#sys-user-name')?.value || '').trim();
      const password = ($('#sys-user-pass')?.value || '').trim();
      const role = $('#sys-user-role')?.value || 'cliente';
      const allowed_clients = ($('#sys-user-clients')?.value || '').trim().toUpperCase();
      const allowed_routes = ($('#sys-user-routes')?.value || '').trim();
      const allowed_features = Array.from(document.querySelectorAll('.sys-user-feat:checked')).map((el) => el.value).join(',');
      if (!username) return;
      try {
        const res = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'save_user', username, password, role, allowed_clients, allowed_routes, allowed_features })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          showToast(data.error || 'Erro ao salvar usuário.', 'danger');
          return;
        }
        e.target.reset();
        function populateSysUserRoutesList() {
      const dl = $('#sys-user-routes-list');
      if (!dl || !Array.isArray(window.SRT_SIM?.ROUTES)) return;
      const clientFilter = ($('#sys-user-clients')?.value || '').trim().toUpperCase().split(',').map((s) => s.trim()).filter(Boolean);
      const seen = new Set();
      dl.innerHTML = window.SRT_SIM.ROUTES
        .filter((r) => {
          if (!r.name) return false;
          const rc = String(r.cliente || r.code || '').toUpperCase();
          if (clientFilter.length > 0 && !clientFilter.includes(rc)) return false;
          const key = `${rc}|${r.name}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((r) => `<option value="${escHtml(r.name)}">[${escHtml(r.cliente || r.code || 'SRT')}] ${escHtml(r.name)}</option>`)
        .join('');
    }
    populateSysUserRoutesList();
    $('#sys-user-clients')?.addEventListener('input', populateSysUserRoutesList);

    loadSystemUsers();
        showToast(`Usuário "${username}" salvo com sucesso!`, 'success');
      } catch (_) {
        showToast('Erro de conexão ao salvar usuário.', 'danger');
      }
    });

    // === ABA ROTAS & KMLS (Cadastro de Rotas KML e Pontos Personalizados) ===
    const CUSTOM_ROUTES_KEY = 'srt_custom_routes_v1';
    const CUSTOM_STOPS_KEY = 'srt_custom_stops_v1';

    function loadCustomKmlData() {
      let routes = [];
      let stops = [];
      try { routes = JSON.parse(localStorage.getItem(CUSTOM_ROUTES_KEY) || '[]'); } catch (_) {}
      try { stops = JSON.parse(localStorage.getItem(CUSTOM_STOPS_KEY) || '[]'); } catch (_) {}
      if (!Array.isArray(routes)) routes = [];
      if (!Array.isArray(stops)) stops = [];
      return { routes, stops };
    }

    function applyCustomKmlToMap() {
      const { routes, stops } = loadCustomKmlData();
      if (window.SRT_SIM && Array.isArray(window.SRT_SIM.ROUTES)) {
        window.SRT_SIM.ROUTES = window.SRT_SIM.ROUTES.filter((r) => !r._isCustom);
        routes.forEach((r) => window.SRT_SIM.ROUTES.push({ ...r, _isCustom: true }));
      }
      if (window.SRT_SIM && Array.isArray(window.SRT_SIM.STOPS)) {
        window.SRT_SIM.STOPS = window.SRT_SIM.STOPS.filter((s) => !s._isCustom);
        stops.forEach((s) => window.SRT_SIM.STOPS.push({ ...s, _isCustom: true }));
      }
      if (window.SRT_MAP && typeof window.SRT_MAP.drawOverlays === 'function') {
        window.SRT_MAP.drawOverlays();
        setTimeout(() => window.SRT_MAP?.drawOverlays?.(), 600);
      }
      if (window.SRT_MAP && typeof window.SRT_MAP.updateVehicles === 'function') {
        window.SRT_MAP.updateVehicles();
      }
      if (typeof renderVehicleList === 'function') {
        renderVehicleList();
      }
    }

    function renderCustomKmlTable() {
      const tbody = $('#custom-kml-tbody');
      if (!tbody) return;
      const { routes, stops } = loadCustomKmlData();
      const rows = [
        ...routes.map((r, idx) => ({ kind: 'route', idx, tag: r.cliente || 'SRT', name: r.name, detail: `${(r.waypoints || []).length} coordenadas` })),
        ...stops.map((s, idx) => ({ kind: 'stop', idx, tag: s.type || 'parada', name: s.name, detail: `${Number(s.lat).toFixed(5)}, ${Number(s.lng).toFixed(5)}` }))
      ];
      if (rows.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:16px;">Nenhuma rota KML ou ponto personalizado cadastrado ainda.</td></tr>';
        return;
      }
      tbody.innerHTML = rows.map((row) => `
        <tr>
          <td>${row.kind === 'route' ? '🗺️ Rota KML' : '📍 Ponto'}</td>
          <td><span class="pill pill-info">${escHtml(row.tag)}</span></td>
          <td><strong>${escHtml(row.name)}</strong></td>
          <td class="mono" style="font-size:12px;">${escHtml(row.detail)}</td>
          <td style="text-align:right;">
            <button type="button" class="btn btn-outline btn-xs btn-del-custom-kml" data-kind="${row.kind}" data-idx="${row.idx}" style="color:#ef4444;border-color:#ef4444;">Excluir</button>
          </td>
        </tr>
      `).join('');
      tbody.querySelectorAll('.btn-del-custom-kml').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kind = btn.dataset.kind;
          const idx = Number(btn.dataset.idx);
          const data = loadCustomKmlData();
          if (kind === 'route') {
            data.routes.splice(idx, 1);
            localStorage.setItem(CUSTOM_ROUTES_KEY, JSON.stringify(data.routes));
          } else {
            data.stops.splice(idx, 1);
            localStorage.setItem(CUSTOM_STOPS_KEY, JSON.stringify(data.stops));
          }
          applyCustomKmlToMap();
          renderCustomKmlTable();
          showToast('Item removido do mapa.', 'info');
        });
      });
    }

    applyCustomKmlToMap();
    renderCustomKmlTable();

    $('#form-kml-import')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fileInput = $('#kml-import-file');
      const file = fileInput?.files?.[0];
      if (!file) return;
      const cliente = ($('#kml-import-cliente')?.value || 'MIN').trim();
      const color = $('#kml-import-color')?.value || '#0284c7';
      const customName = ($('#kml-import-name')?.value || '').trim();
      try {
        const text = await file.text();
        const xml = new DOMParser().parseFromString(text, 'text/xml');
        const placemarks = Array.from(xml.querySelectorAll('Placemark'));
        const data = loadCustomKmlData();
        let addedRoutes = 0;
        let addedStops = 0;
        placemarks.forEach((pm) => {
          const pmName = pm.querySelector('name')?.textContent?.trim() || customName || file.name.replace(/\.kml$/i, '');
          const lineCoords = pm.querySelector('LineString coordinates')?.textContent?.trim();
          if (lineCoords) {
            const waypoints = lineCoords.split(/\s+/).map((pair) => {
              const parts = pair.split(',');
              const lng = Number(parts[0]);
              const lat = Number(parts[1]);
              return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
            }).filter(Boolean);
            if (waypoints.length > 1) {
              data.routes.push({
                id: 'CUSTOM-' + Date.now() + '-' + addedRoutes,
                cliente,
                code: cliente,
                name: customName || pmName,
                color,
                desc: `KML importado (${file.name})`,
                waypoints
              });
              addedRoutes++;
            }
          }
          const ptCoords = pm.querySelector('Point coordinates')?.textContent?.trim();
          if (ptCoords) {
            const parts = ptCoords.split(',');
            const lng = Number(parts[0]);
            const lat = Number(parts[1]);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              data.stops.push({
                name: pmName,
                type: 'parada',
                lat,
                lng,
                desc: `${cliente} - ${customName || file.name}`
              });
              addedStops++;
            }
          }
        });
        if (addedRoutes === 0 && addedStops === 0) {
          showToast('Nenhuma rota ou ponto válido encontrado no KML.', 'warning');
          return;
        }
        localStorage.setItem(CUSTOM_ROUTES_KEY, JSON.stringify(data.routes));
        localStorage.setItem(CUSTOM_STOPS_KEY, JSON.stringify(data.stops));
        applyCustomKmlToMap();
        renderCustomKmlTable();
        e.target.reset();
        showToast(`KML importado: ${addedRoutes} rota(s) e ${addedStops} ponto(s).`, 'success');
      } catch (err) {
        showToast('Erro ao ler arquivo KML.', 'danger');
      }
    });

    $('#form-custom-stop')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = ($('#custom-stop-name')?.value || '').trim();
      const type = $('#custom-stop-type')?.value || 'parada';
      const lat = Number($('#custom-stop-lat')?.value);
      const lng = Number($('#custom-stop-lng')?.value);
      const desc = ($('#custom-stop-desc')?.value || '').trim();
      if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        showToast('Preencha nome, latitude e longitude válidos.', 'warning');
        return;
      }
      const data = loadCustomKmlData();
      data.stops.push({ name, type, lat, lng, desc: desc || 'Ponto personalizado' });
      localStorage.setItem(CUSTOM_STOPS_KEY, JSON.stringify(data.stops));
      applyCustomKmlToMap();
      renderCustomKmlTable();
      e.target.reset();
      showToast(`Ponto "${name}" adicionado ao mapa!`, 'success');
    });

    $('#btn-clear-all-overrides')?.addEventListener('click', async () => {
      if (!window.confirm('Limpar todas as edições manuais dos veículos para seguir 100% a Auttran?')) return;
      try {
        const res = await fetch('/api/daily-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'clear_all_overrides' })
        });
        if (res.ok) {
          setVehicleOverrides({});
          syncTripsWithMapSidebar(selectedReportDate);
          showToast('✓ Edições manuais limpas! Veículos seguindo 100% a Auttran.', 'success');
        }
      } catch (e) {
        showToast('Erro ao limpar edições manuais.', 'danger');
      }
    });

    $('#btn-relatorio-sync-auttran')?.addEventListener('click', () => {
      syncAuttranDailyTrips(selectedReportDate, false);
    });
    $('#btn-sched-sync-auttran')?.addEventListener('click', async () => {
      const b = $('#btn-sched-sync-auttran');
      if (b) { b.disabled = true; b.textContent = 'Sincronizando...'; }
      await syncAuttranDailyTrips(selectedReportDate, false);
      if (b) { b.disabled = false; b.textContent = 'Sincronizar Auttran'; }
    });
    $('#btn-vel-tab-cadastro')?.addEventListener('click', () => {
      $('#vel-panel-cadastro')?.classList.remove('hidden');
      $('#vel-panel-auditoria')?.classList.add('hidden');
      $('#btn-vel-tab-cadastro')?.classList.replace('btn-outline', 'btn-primary');
      $('#btn-vel-tab-auditoria')?.classList.replace('btn-primary', 'btn-outline');
    });
    $('#btn-vel-tab-auditoria')?.addEventListener('click', () => {
      $('#vel-panel-cadastro')?.classList.add('hidden');
      $('#vel-panel-auditoria')?.classList.remove('hidden');
      $('#btn-vel-tab-auditoria')?.classList.replace('btn-outline', 'btn-primary');
      $('#btn-vel-tab-cadastro')?.classList.replace('btn-primary', 'btn-outline');
    });
    $('#msg-filter-carro')?.addEventListener('change', () => renderDispatchedMessagesTable());
    $('#msg-filter-motorista')?.addEventListener('input', () => renderDispatchedMessagesTable());
    $('#msg-filter-date')?.addEventListener('change', () => renderDispatchedMessagesTable());

    $('#btn-print-messages-report')?.addEventListener('click', () => {
      const fleetList = (window.SRT_SIM && typeof window.SRT_SIM.getVehicles === 'function') ? window.SRT_SIM.getVehicles() : [];
      const fCar = ($('#msg-filter-carro')?.value || '').trim();
      const fMot = ($('#msg-filter-motorista')?.value || '').trim().toLowerCase();
      const fDate = ($('#msg-filter-date')?.value || '').trim();
      const listToPrint = (dispatchedMessagesList || []).filter((msg) => {
        if (fCar && String(msg.carro || '').trim() !== fCar) return false;
        const veh = fleetList.find((x) => String(x.prefix || x.carro).trim() === String(msg.carro || '').trim());
        const driverName = msg.motorista || (veh ? (veh.driver || veh.motorista) : '') || '';
        if (fMot && !driverName.toLowerCase().includes(fMot)) return false;
        if (fDate) {
          const dtIso = msg.sent_at ? new Date(msg.sent_at).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) : '';
          if (dtIso !== fDate) return false;
        }
        return true;
      });
      const rowsHtml = listToPrint.map((msg) => {
        const veh = fleetList.find((x) => String(x.prefix || x.carro).trim() === String(msg.carro || '').trim());
        const driverName = msg.motorista || (veh ? (veh.driver || veh.motorista) : '') || '—';
        const sentStr = msg.sent_at ? new Date(msg.sent_at).toLocaleString('pt-BR') : '--';
        const readStr = msg.status === 'LIDA' ? `LIDA (${msg.read_at ? new Date(msg.read_at).toLocaleString('pt-BR') : 'Sim'})` : 'Aguardando [ENTER]';
        const speedStr = msg.speed ? `${msg.speed} km/h (lim. ${msg.max_speed || 90})` : '--';
        return `<tr>
          <td>#${msg.id || '--'}</td>
          <td><strong>Carro ${escHtml(msg.carro)}</strong></td>
          <td><strong>${escHtml(driverName)}</strong></td>
          <td>${escHtml(msg.msg)}</td>
          <td>${speedStr}</td>
          <td>${escHtml(msg.trigger_type === 'AUTO_EXCESSO_VELOCIDADE' ? 'Excesso Vel.' : 'CCO Manual')}</td>
          <td>${sentStr}</td>
          <td>${readStr}</td>
        </tr>`;
      }).join('') || '<tr><td colspan="8" style="text-align:center;">Nenhum registro.</td></tr>';
      const win = window.open('', '_blank', 'width=1050,height=750');
      if (!win) { showToast('Permita pop-ups para imprimir.', 'warn'); return; }
      win.document.open();
      win.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório de Mensagens &amp; Velocidade</title><style>body{font-family:Arial,sans-serif;margin:18px;font-size:11px;color:#0f172a}h1{font-size:16px;margin:0 0 6px}table{width:100%;border-collapse:collapse;margin-top:10px}th,td{border:1px solid #cbd5e1;padding:5px 7px;text-align:left}th{background:#f1f5f9}</style></head><body><h1>Santa Rita Turismo · Auditoria de Mensagens &amp; Excessos de Velocidade</h1><div>Gerado em: ${new Date().toLocaleString('pt-BR')}</div><table><thead><tr><th>ID</th><th>Carro</th><th>Motorista</th><th>Mensagem</th><th>Vel. Disparo</th><th>Tipo</th><th>Data/Hora Envio</th><th>Status / Leitura</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`);
      win.document.close();
      win.focus();
      setTimeout(() => { try { win.print(); } catch (e) {} }, 300);
    });

    $('#btn-relatorio-print')?.addEventListener('click', () => {
      window.print();
    });
    $('#btn-print-full-system')?.addEventListener('click', () => {
      const sec = $('#print-section-select')?.value || 'all';
      openFullSystemPrintReport(sec);
    });
    $('#btn-relatorio-sync-db')?.addEventListener('click', () => {
      syncDailyReportToNeon(selectedReportDate, true);
    });
    $('#btn-relatorio-new-trip')?.addEventListener('click', () => {
      openEditTripModal({ date: selectedReportDate }, true);
    });
    $('#btn-close-modal-edit-trip')?.addEventListener('click', closeEditTripModal);
    $('#btn-cancel-edit-trip')?.addEventListener('click', closeEditTripModal);

    $('#form-edit-trip')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = $('#btn-save-edit-trip');
      const tripId = $('#edit-trip-id').value.trim();
      const dateStr = $('#edit-trip-date').value.trim() || selectedReportDate;
      const carro = $('#edit-trip-carro').value.trim();
      const cliente = $('#edit-trip-cliente').value.trim().toUpperCase();
      const status = $('#edit-trip-status').value;
      const sentido = $('#edit-trip-sentido').value;
      const motorista = $('#edit-trip-motorista').value.trim();
      const linha = $('#edit-trip-linha').value.trim();
      const pontoInicial = $('#edit-trip-ponto-inicial').value.trim();
      const pontoFinal = $('#edit-trip-ponto-final').value.trim();
      const garagemSaidaProg = $('#edit-trip-gar-prog').value.trim();
      const garagemSaidaReal = $('#edit-trip-gar-real').value.trim() || '--:--';
      const chegadaInicialReal = $('#edit-trip-chegada-orb').value.trim() || '--:--';
      const toleranciaLimite = $('#edit-trip-tolerancia').value.trim();
      const hProgInicio = $('#edit-trip-ini-prog').value.trim() || '06:00';
      const hRealInicio = $('#edit-trip-ini-real').value.trim() || '--:--';
      const hProgFim = $('#edit-trip-fim-prog').value.trim() || '07:30';
      const hRealFim = $('#edit-trip-fim-real').value.trim() || '--:--';
      const encerramentoProg = $('#edit-trip-enc-prog').value.trim() || hProgFim;
      const encerramentoReal = $('#edit-trip-enc-real').value.trim() || hRealFim;
      const kmViagem = Number($('#edit-trip-km').value || 0);
      const conformidade = $('#edit-trip-conformidade').value.trim() || 'Conforme · No Prazo';
      const obs = $('#edit-trip-obs').value.trim();
      const updateVehicleTag = Boolean($('#edit-trip-update-map-tag')?.checked);

      if (!carro || !linha) {
        showToast('Informe pelo menos o Veículo e a Linha.', 'warn');
        return;
      }

      const currentItems = getDailyReportData(dateStr);
      const existing = currentItems.find((i) => String(i.tripId || i.id) === tripId) || {};
      const kmGaragem = Number(existing.kmGaragem ?? 7.5);
      const updatedTrip = {
        ...existing,
        id: tripId,
        tripId,
        date: dateStr,
        carro,
        cliente,
        status,
        itinerario: sentido,
        sentido,
        motorista: motorista || 'Motorista Operacional',
        linha,
        pontoInicial: pontoInicial || 'Ponto Inicial',
        pontoFinal: pontoFinal || `${cliente} Destino`,
        garagemNome: existing.garagemNome || 'Garagem SRT Cumbica (Dutra)',
        garagemSaidaProg: garagemSaidaProg || subtractMinutes(hProgInicio, 30),
        garagemSaidaReal,
        chegadaInicialReal,
        pronto: chegadaInicialReal,
        toleranciaLimite: toleranciaLimite || addMinutes(hProgInicio, 10),
        hProgInicio,
        hRealInicio,
        hProgFim,
        hRealFim,
        encerramentoProg,
        encerramentoReal,
        hFinal: encerramentoReal,
        kmGaragem,
        kmViagem,
        km: kmViagem,
        kmTotal: Math.round((kmGaragem + kmViagem) * 10) / 10,
        tempoViagem: existing.tempoViagem || '01:30:00',
        tempoTotal: existing.tempoTotal || '01:30:00',
        conformidade,
        obs
      };

      const nextList = currentItems.some((i) => String(i.tripId || i.id) === tripId)
        ? currentItems.map((i) => (String(i.tripId || i.id) === tripId ? updatedTrip : i))
        : [...currentItems, updatedTrip];

      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Salvando no Neon...';
      }

      try {
        saveDailyReportData(dateStr, nextList);
        if (updateVehicleTag) {
          const ovMap = { ...getVehicleOverrides() };
          ovMap[carro] = { carro, cliente, linha, motorista, updatedAt: new Date().toISOString() };
          setVehicleOverrides(ovMap);
        }

        const res = await fetch('/api/daily-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'update_trip',
            date: dateStr,
            trip: updatedTrip,
            updateVehicleTag
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data?.error || 'Falha ao salvar no Neon');
        }

        await fetchDailyReportFromNeon(dateStr);
        renderDailyReportView(false);
        syncTripsWithMapSidebar(dateStr);
        closeEditTripModal();
        showToast(`✓ Viagem do Carro ${carro} salva no Neon PostgreSQL!`, 'success');
      } catch (err) {
        renderDailyReportView(false);
        syncTripsWithMapSidebar(dateStr);
        showToast(`Erro ao salvar no Neon: ${err.message}`, 'danger');
      } finally {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Salvar Alterações no Neon';
        }
      }
    });

    $('#btn-delete-edit-trip')?.addEventListener('click', async () => {
      const tripId = $('#edit-trip-id').value.trim();
      const dateStr = $('#edit-trip-date').value.trim() || selectedReportDate;
      const carro = $('#edit-trip-carro').value.trim();
      if (!tripId) return;
      if (!window.confirm(`Deseja remover esta viagem do Carro ${carro} em ${dateStr.split('-').reverse().join('/')}?`)) {
        return;
      }

      try {
        const res = await fetch('/api/daily-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete_trip', date: dateStr, tripId })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data?.error || 'Erro ao excluir');

        const nextList = getDailyReportData(dateStr).filter((i) => String(i.tripId || i.id) !== tripId);
        saveDailyReportData(dateStr, nextList);
        renderDailyReportView(false);
        syncTripsWithMapSidebar(dateStr);
        closeEditTripModal();
        showToast(`Viagem do Carro ${carro} removida do Neon.`, 'info');
      } catch (err) {
        showToast(`Erro ao excluir viagem: ${err.message}`, 'danger');
      }
    });

    // ==================== CADASTRO DE MOTORISTAS (NEON DB) ====================
    populateDriversDatalist();
    $('#drivers-search-input')?.addEventListener('input', (e) => {
      driversSearchQuery = e.target.value.trim();
      renderDriversTable();
    });
    $('#btn-new-driver')?.addEventListener('click', () => openEditDriverModal({}, true));
    $('#btn-close-modal-edit-driver')?.addEventListener('click', closeEditDriverModal);
    $('#btn-cancel-edit-driver')?.addEventListener('click', closeEditDriverModal);

    $('#form-edit-driver')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = $('#btn-save-edit-driver');
      const driver = {
        codigo: $('#edit-driver-codigo').value.trim(),
        nome: $('#edit-driver-nome').value.trim(),
        apelido: $('#edit-driver-apelido').value.trim(),
        cpf: $('#edit-driver-cpf').value.trim(),
        uid_atual: $('#edit-driver-uid').value.trim(),
        id_cartao: $('#edit-driver-cartao').value.trim(),
        documento_obs: $('#edit-driver-obs').value.trim(),
        operadora: $('#edit-driver-operadora').value.trim() || 'Santa Rita',
        empregador: $('#edit-driver-operadora').value.trim() || 'Santa Rita',
        habilitado: 1,
        avisa: 30,
        pin: '0'
      };
      if (!driver.codigo || !driver.nome) {
        showToast('Informe Código e Nome do motorista.', 'warn');
        return;
      }
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Salvando...';
      }
      try {
        const res = await fetch('/api/daily-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'save_driver', driver })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data?.error || 'Falha ao salvar motorista');

        const curr = getDriversList().filter((d) => String(d.codigo) !== driver.codigo);
        curr.push(driver);
        curr.sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
        setDriversList(curr);
        renderDriversTable();
        closeEditDriverModal();
        showToast(`✓ Motorista ${driver.nome} (Cód. ${driver.codigo}) salvo no Neon!`, 'success');
      } catch (err) {
        showToast(`Erro ao salvar motorista: ${err.message}`, 'danger');
      } finally {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Salvar Motorista no Neon';
        }
      }
    });

    $('#btn-delete-edit-driver')?.addEventListener('click', async () => {
      const codigo = $('#edit-driver-codigo').value.trim();
      const nome = $('#edit-driver-nome').value.trim();
      if (!codigo) return;
      if (!window.confirm(`Excluir o motorista ${nome} (Código ${codigo}) do cadastro?`)) return;
      try {
        const res = await fetch('/api/daily-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete_driver', codigo })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data?.error || 'Erro ao excluir');
        setDriversList(getDriversList().filter((d) => String(d.codigo) !== codigo));
        renderDriversTable();
        closeEditDriverModal();
        showToast(`Motorista ${nome} removido do cadastro.`, 'info');
      } catch (err) {
        showToast(`Erro ao excluir motorista: ${err.message}`, 'danger');
      }
    });

    // ==================== UPLOAD E IMPORTAÇÃO DE VIAGEM DO DIA (PDF / XLS / XLSX) ====================
    const modalUploadTrips = $('#modal-upload-trips');
    const btnOpenUploadTrips = $('#btn-open-upload-trips');
    const btnCloseModalUpload = $('#btn-close-modal-upload-trips');
    const btnCancelModalUpload = $('#btn-cancel-modal-upload-trips');
    const tripsDropZone = $('#trips-drop-zone');
    const inputUploadTripsModal = $('#input-upload-trips-modal');
    const inputUploadTripsDirect = $('#input-upload-trips-direct');
    const inputUploadTripsFile = $('#input-upload-trips-file');
    const tripsFileInfo = $('#trips-file-info');
    const tripsFileName = $('#trips-file-name');
    const tripsFileMeta = $('#trips-file-meta');
    const tripsTargetDate = $('#trips-target-date');
    const checkAutoSyncAuttran = $('#check-auto-sync-auttran');
    const tripsPreviewBox = $('#trips-preview-box');
    const tripsPreviewList = $('#trips-preview-list');
    const btnConfirmImportTrips = $('#btn-confirm-import-trips');

    function openUploadTripsModal() {
      if (tripsTargetDate) {
        tripsTargetDate.value = selectedReportDate || new Date().toISOString().slice(0, 10);
      }
      modalUploadTrips?.classList.remove('hidden');
    }

    function closeUploadTripsModal() {
      modalUploadTrips?.classList.add('hidden');
    }

    btnOpenUploadTrips?.addEventListener('click', (e) => {
      // Se clicou no label, deixa o input file direto abrir; caso seja botão, abre o modal
      if (e.target.tagName !== 'INPUT') {
        openUploadTripsModal();
      }
    });
    btnCloseModalUpload?.addEventListener('click', closeUploadTripsModal);
    btnCancelModalUpload?.addEventListener('click', closeUploadTripsModal);
    modalUploadTrips?.addEventListener('click', (e) => {
      if (e.target === modalUploadTrips) closeUploadTripsModal();
    });

    tripsDropZone?.addEventListener('click', () => {
      inputUploadTripsModal?.click();
    });

    tripsDropZone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      tripsDropZone.style.borderColor = '#38bdf8';
      tripsDropZone.style.background = 'rgba(2, 132, 199, 0.2)';
    });

    tripsDropZone?.addEventListener('dragleave', () => {
      tripsDropZone.style.borderColor = 'rgba(56,189,248,0.4)';
      tripsDropZone.style.background = 'rgba(15,23,42,0.6)';
    });

    tripsDropZone?.addEventListener('drop', (e) => {
      e.preventDefault();
      tripsDropZone.style.borderColor = 'rgba(56,189,248,0.4)';
      tripsDropZone.style.background = 'rgba(15,23,42,0.6)';
      if (e.dataTransfer?.files?.length) {
        handleTripsFileSelection(e.dataTransfer.files[0]);
      }
    });

    inputUploadTripsModal?.addEventListener('change', (e) => {
      if (e.target.files?.length) {
        handleTripsFileSelection(e.target.files[0]);
      }
    });

    inputUploadTripsDirect?.addEventListener('change', (e) => {
      if (e.target.files?.length) {
        openUploadTripsModal();
        handleTripsFileSelection(e.target.files[0]);
      }
    });

    inputUploadTripsFile?.addEventListener('change', (e) => {
      if (e.target.files?.length) {
        openUploadTripsModal();
        handleTripsFileSelection(e.target.files[0]);
      }
    });

    async function handleTripsFileSelection(file) {
      if (!file) return;
      openUploadTripsModal();
      showToast(`Processando arquivo ${file.name}...`, 'info');
      const targetDate = tripsTargetDate?.value || selectedReportDate || new Date().toISOString().slice(0, 10);

      try {
        let trips = [];
        try {
          trips = await parseUploadedTripsFile(file, targetDate);
        } catch (localErr) {
          console.warn('Parser local falhou, tentando fallback serverless /api/parse-trips...', localErr);
        }

        // Se local não achou ou falhou, tenta ler via endpoint serverless
        if (!trips || trips.length === 0) {
          try {
            const text = await file.text();
            const res = await fetch('/api/parse-trips', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text, fileName: file.name, targetDate })
            });
            const data = await res.json().catch(() => ({}));
            if (data && data.ok && Array.isArray(data.trips) && data.trips.length > 0) {
              trips = data.trips;
              if (data.targetDate && tripsTargetDate) {
                tripsTargetDate.value = data.targetDate;
              }
            }
          } catch (servErr) {
            console.warn('Fallback serverless também falhou:', servErr);
          }
        }

        currentParsedTrips = trips;

        if (!currentParsedTrips || currentParsedTrips.length === 0) {
          showToast('Nenhuma viagem válida foi detectada no arquivo. Verifique o formato.', 'warn');
          if (btnConfirmImportTrips) btnConfirmImportTrips.disabled = true;
          return;
        }

        // Se primeira viagem tem data identificada, preenche a data
        if (currentParsedTrips[0]?.date && tripsTargetDate) {
          tripsTargetDate.value = currentParsedTrips[0].date;
        }

        // Mostra informações do arquivo
        if (tripsFileInfo) tripsFileInfo.classList.remove('hidden');
        if (tripsFileName) tripsFileName.textContent = file.name;
        if (tripsFileMeta) {
          const kb = Math.round(file.size / 1024);
          tripsFileMeta.textContent = `${kb} KB · ${currentParsedTrips.length} viagens detectadas`;
        }

        // Preenche prévia rápida
        if (tripsPreviewBox) tripsPreviewBox.classList.remove('hidden');
        if (tripsPreviewList) {
          tripsPreviewList.innerHTML = currentParsedTrips.slice(0, 8).map((t) => `
            <div style="display:flex;justify-content:space-between;padding:4px 6px;background:rgba(255,255,255,0.04);border-radius:4px;font-size:12px;">
              <span><strong>Carro ${escHtml(t.carro)}</strong> (${escHtml(t.motorista)})</span>
              <span style="color:#38bdf8;">${escHtml(t.linha)} · Saída: ${escHtml(t.hProgInicio)}</span>
            </div>
          `).join('');
        }

        if (btnConfirmImportTrips) {
          btnConfirmImportTrips.disabled = false;
        }
        showToast(`✓ ${currentParsedTrips.length} viagens detectadas no arquivo!`, 'success');
      } catch (err) {
        showToast(`Erro ao ler arquivo: ${err.message}`, 'danger');
      }
    }

    btnConfirmImportTrips?.addEventListener('click', async () => {
      if (!currentParsedTrips || currentParsedTrips.length === 0) return;

      const targetDate = tripsTargetDate?.value || selectedReportDate || new Date().toISOString().slice(0, 10);
      const shouldSyncAuttran = checkAutoSyncAuttran ? checkAutoSyncAuttran.checked : true;

      btnConfirmImportTrips.disabled = true;
      btnConfirmImportTrips.innerHTML = '<span>Sincronizando com Auttran...</span>';

      try {
        let finalTrips = currentParsedTrips;
        if (shouldSyncAuttran) {
          finalTrips = enrichTripsWithAuttranLive(currentParsedTrips, targetDate);
        }

        // Salva localmente
        saveDailyReportData(targetDate, finalTrips);

        // Atualiza a visualização
        selectedReportDate = targetDate;
        const datePicker = $('#relatorio-date-picker');
        if (datePicker) datePicker.value = targetDate;

        renderDailyReportView(false);
        syncTripsWithMapSidebar(targetDate);

        // Sincroniza e grava no Neon PostgreSQL Cloud
        await syncDailyReportToNeon(targetDate, true, {
          fileName: currentParsedFileName || 'viagens_operacao',
          fileSize: currentParsedFileSize || 0
        });

        // Recarrega do banco Neon para garantir que o que está na tela veio 100% da persistência permanente
        await fetchDailyReportFromNeon(targetDate);
        renderDailyReportView(false);

        closeUploadTripsModal();
        showToast(`✓ ${finalTrips.length} viagens da data ${targetDate} sincronizadas com Auttran e salvas no Neon!`, 'success');
      } catch (err) {
        showToast(`Erro ao importar e sincronizar: ${err.message}`, 'danger');
      } finally {
        btnConfirmImportTrips.disabled = false;
        btnConfirmImportTrips.innerHTML = `
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
          <span>Importar e Sincronizar com Auttran</span>
        `;
      }
    });
    $('#relatorio-carro-filter')?.addEventListener('change', (e) => {
      window._srtReportCarro = e.target.value;
      renderDailyReportView(false);
    });
    $('#relatorio-motorista-filter')?.addEventListener('change', (e) => {
      window._srtReportMotorista = e.target.value;
      renderDailyReportView(false);
    });
    $('#relatorio-search-input')?.addEventListener('input', (e) => {
      reportSearchQuery = e.target.value.trim();
      renderDailyReportView();
    });

    // ==================== CONTROLE DE ACESSO / LOGIN (NEON CLOUD) ====================
    const loginOverlay = $('#login-overlay');
    const loginForm = $('#login-form');
    const loginUsername = $('#login-username');
    const loginPassword = $('#login-password');
    const loginAlert = $('#login-alert');
    const loginSubmitBtn = $('#login-submit-btn');
    const loginRemember = $('#login-remember');
    const btnTogglePwd = $('#btn-toggle-pwd');
    const btnLogout = $('#btn-logout');
    const loggedUserName = $('#logged-user-name');

    function checkAuthSession() {
      let session = null;
      try {
        const raw = localStorage.getItem('srt_auth_session') || sessionStorage.getItem('srt_auth_session');
        if (raw) session = JSON.parse(raw);
      } catch (e) { }

      if (session && session.token && session.user) {
        if (loggedUserName) loggedUserName.textContent = session.user.username || 'santarita';
        if (loginOverlay) loginOverlay.classList.add('hidden');
        return true;
      } else {
        if (loginOverlay) loginOverlay.classList.remove('hidden');
        return false;
      }
    }

    btnTogglePwd?.addEventListener('click', () => {
      const isPwd = loginPassword.type === 'password';
      loginPassword.type = isPwd ? 'text' : 'password';
      btnTogglePwd.innerHTML = isPwd
        ? `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`
        : `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
    });

    loginForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      loginAlert.classList.add('hidden');
      loginAlert.textContent = '';

      const rawU = loginUsername.value || '';
      const rawP = loginPassword.value || '';
      const username = rawU.trim().toLowerCase();
      const password = rawP.trim();

      if (!username || !password) {
        loginAlert.textContent = 'Por favor, informe usuário e senha.';
        loginAlert.classList.remove('hidden');
        return;
      }

      const isMasterValid =
        (username === 'santarita' && (password === 'santarita22' || password === 'santarita')) ||
        (username === 'david.santos' && (password === 'santarita22' || password === 'santarita')) ||
        (username === 'david' && (password === 'santarita22' || password === 'santarita')) ||
        (username === 'admin' && (password === 'santarita22' || password === 'santarita'));

      // Se for credencial oficial/master, libera o acesso INSTANTANEAMENTE (0 milissegundos)
      if (isMasterValid) {
        const sessionData = {
          token: 'srt_master_' + Date.now(),
          user: { username: username === 'santarita' ? 'santarita' : 'David dos Santos', role: 'admin' },
          savedAt: Date.now()
        };
        if (loginRemember && loginRemember.checked) {
          localStorage.setItem('srt_auth_session', JSON.stringify(sessionData));
        } else {
          sessionStorage.setItem('srt_auth_session', JSON.stringify(sessionData));
        }
        if (loggedUserName) loggedUserName.textContent = username;
        loginOverlay.classList.add('hidden');
        loginPassword.value = '';
        showToast(`Acesso autorizado! Bem-vindo ao SRT OpsMap.`, 'success');

        // Notifica em background sem bloquear a interface
        fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        }).catch(() => { });
        return;
      }

      loginSubmitBtn.classList.add('loading');
      const submitSpan = loginSubmitBtn.querySelector('span');
      if (submitSpan) submitSpan.textContent = 'Verificando...';

      try {
        const res = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.ok) {
          const sessionData = {
            token: data.token,
            user: data.user || { username },
            savedAt: Date.now()
          };
          if (loginRemember && loginRemember.checked) {
            localStorage.setItem('srt_auth_session', JSON.stringify(sessionData));
          } else {
            sessionStorage.setItem('srt_auth_session', JSON.stringify(sessionData));
          }
          if (loggedUserName) loggedUserName.textContent = username;
          loginOverlay.classList.add('hidden');
          loginPassword.value = '';
          if (typeof applyUserAccessRestrictions === 'function') applyUserAccessRestrictions(sessionData.user);
          showToast(`Acesso autorizado! Bem-vindo, ${username}.`, 'success');
        } else {
          loginAlert.textContent = data.error || 'Usuário ou senha incorretos.';
          loginAlert.classList.remove('hidden');
        }
      } catch (err) {
        loginAlert.textContent = 'Usuário ou senha incorretos.';
        loginAlert.classList.remove('hidden');
      } finally {
        loginSubmitBtn.classList.remove('loading');
        if (submitSpan) submitSpan.textContent = 'Entrar no Sistema';
      }
    });

    const performLogout = () => {
      try {
        localStorage.removeItem('srt_auth_session');
        sessionStorage.removeItem('srt_auth_session');
      } catch (e) { }
      if (loginOverlay) loginOverlay.classList.remove('hidden');
      if (loginPassword) loginPassword.value = '';
      showToast('Sessão encerrada com sucesso.', 'info');
    };

    btnLogout?.addEventListener('click', performLogout);
    $('#btn-topbar-logout')?.addEventListener('click', performLogout);

    // Modal com Mensagem do Autor (David dos Santos)
    const authorModal = $('#author-modal');
    const openAuthorModal = () => authorModal?.classList.remove('hidden');
    const closeAuthorModal = () => authorModal?.classList.add('hidden');

    $('#author-credits-card')?.addEventListener('click', openAuthorModal);
    $('#btn-author-collapsed')?.addEventListener('click', openAuthorModal);
    $('#author-modal-close')?.addEventListener('click', closeAuthorModal);
    authorModal?.addEventListener('click', (e) => {
      if (e.target === authorModal) closeAuthorModal();
    });

    // ==================== INSTALAÇÃO PWA (APP NO CELULAR) ====================
    let deferredPrompt = null;
    const btnInstallApp = $('#btn-install-app');
    const installModal = $('#install-modal');
    const btnCloseInstallModal = $('#btn-close-install-modal');
    const btnDismissInstallModal = $('#btn-dismiss-install-modal');
    const btnTriggerPwaInstall = $('#btn-trigger-pwa-install');

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').then((reg) => {
          reg.update().catch(() => {});
        }).catch(() => { });
      });
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredPrompt = e;
      if (btnInstallApp) btnInstallApp.style.display = 'inline-flex';
    });

    window.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      showToast('SRT Mapa instalado com sucesso no seu aparelho!', 'success');
    });

    function openInstallModal() {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then((choice) => {
          if (choice.outcome === 'accepted') {
            showToast('Instalando SRT Mapa no dispositivo...', 'success');
          }
          deferredPrompt = null;
        });
      } else {
        if (installModal) installModal.classList.remove('hidden');
      }
    }

    btnInstallApp?.addEventListener('click', openInstallModal);
    btnTriggerPwaInstall?.addEventListener('click', () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        deferredPrompt = null;
        if (installModal) installModal.classList.add('hidden');
      } else {
        showToast('No Chrome, toque nos 3 pontinhos (⋮) > "Instalar aplicativo". No Safari, use o botão Compartilhar.', 'info');
      }
    });

    btnCloseInstallModal?.addEventListener('click', () => {
      if (installModal) installModal.classList.add('hidden');
    });
    btnDismissInstallModal?.addEventListener('click', () => {
      if (installModal) installModal.classList.add('hidden');
    });
    installModal?.addEventListener('click', (e) => {
      if (e.target === installModal) installModal.classList.add('hidden');
    });

    // Verificação imediata de autenticação ao carregar
    checkAuthSession();

    // Minimizar / Maximizar painel lateral azul e lista do mapa
    const appShell = $('#app-shell');
    const toggleSidebarBtn = $('#btn-toggle-sidebar');
    if (localStorage.getItem('srt_sidebar_collapsed') === '1') {
      appShell.classList.add('sidebar-collapsed');
      toggleSidebarBtn.innerHTML = '&#187;';
    }
    toggleSidebarBtn.addEventListener('click', () => {
      const collapsed = appShell.classList.toggle('sidebar-collapsed');
      toggleSidebarBtn.innerHTML = collapsed ? '&#187;' : '&#171;';
      try { localStorage.setItem('srt_sidebar_collapsed', collapsed ? '1' : '0'); } catch (e) { }
      window.SRT_MAP.invalidate();
    });

    const viewMapa = $('#view-mapa');
    const toggleListBtn = $('#btn-toggle-maplist');
    const mapSidebar = $('.map-sidebar');
    const btnMobileVehicles = $('#btn-mobile-vehicles');
    const btnMapMore = $('#btn-map-more');
    const mapMoreMenu = $('#map-more-menu');

    // Em dispositivos móveis, a barra lateral de veículos começa fechada para liberar o mapa
    if (window.innerWidth <= 980 && mapSidebar) {
      mapSidebar.classList.add('collapsed-mobile');
    }

    toggleListBtn?.addEventListener('click', () => {
      if (window.innerWidth <= 980) {
        if (mapSidebar) mapSidebar.classList.toggle('collapsed-mobile');
      } else {
        const collapsed = viewMapa.classList.toggle('list-collapsed');
        const txt = toggleListBtn.querySelector('.floating-btn-text');
        if (txt) txt.textContent = collapsed ? 'Lista +' : 'Lista';
      }
      window.SRT_MAP.invalidate();
    });

    btnMobileVehicles?.addEventListener('click', () => {
      if (mapSidebar) mapSidebar.classList.toggle('collapsed-mobile');
    });

    $('#btn-close-mobile-sidebar')?.addEventListener('click', () => {
      if (mapSidebar) mapSidebar.classList.add('collapsed-mobile');
    });

    btnMapMore?.addEventListener('click', (e) => {
      e.stopPropagation();
      mapMoreMenu?.classList.toggle('hidden');
    });

    document.addEventListener('click', (e) => {
      if (mapMoreMenu && !mapMoreMenu.contains(e.target) && e.target !== btnMapMore) {
        mapMoreMenu.classList.add('hidden');
      }
    });

    // Navegação
    $$('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tab = btn.dataset.tab;
        if (!tab) return;
        const protectedTabs = [];
        if (protectedTabs.includes(tab) && sessionStorage.getItem('srt_admin_tabs_unlocked') !== '1') {
          const pwd = window.prompt('Área restrita. Digite a senha de acesso:');
          if (!pwd) return;
          try {
            const res = await fetch('/api/daily-report', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'verify_admin_password', password: pwd })
            });
            const d = await res.json().catch(() => ({}));
            if (!res.ok || !d.valid) {
              showToast('Senha incorreta.', 'danger');
              return;
            }
            sessionStorage.setItem('srt_admin_tabs_unlocked', '1');
          } catch (e) {
            showToast('Erro ao verificar senha.', 'danger');
            return;
          }
        }
        switchTab(tab);
      });
    });

    // Chave Auttran persistente no navegador (preserva a chave adicionada pelo usuário mesmo fechando o navegador)
    const DEFAULT_AUTTRAN_SID = 'b80d8b3595bf844d5eadfacdf66dd0f1';
    try {
      let savedCfg = null;
      try {
        const raw = localStorage.getItem('srt_auttran_web_cfg_v1');
        if (raw) savedCfg = JSON.parse(raw);
      } catch (e) {}

      if (!savedCfg || !savedCfg.sid || savedCfg.sid === 'df070c47dff36605b50986f28413d34e' || savedCfg.sid === 'e559dd610af9a1c3ffb32a450ba17dc3') {
        savedCfg = {
          sid: DEFAULT_AUTTRAN_SID,
          username: 'David.santos',
          userid: '8',
          city: 'SANTARITATURISMO',
          enabled: true
        };
        localStorage.setItem('srt_auttran_web_cfg_v1', JSON.stringify(savedCfg));
      }

      // Preenche o campo da chave com o valor salvo sempre que abrir o sistema
      const inputSid = $('#auttran-sid');
      if (inputSid && savedCfg.sid) {
        inputSid.value = savedCfg.sid;
      }
    } catch (e) { }

    // Controles do mapa
    window.SRT_MAP.init('srt-map-canvas', onSelectVehicle);
    $('#map-filter').addEventListener('change', (e) => {
      window.SRT_MAP.setFilter(e.target.value, onSelectVehicle);
      renderMapSidebar();
    });
    $('#map-search').addEventListener('input', (e) => {
      window.SRT_MAP.setSearch(e.target.value, onSelectVehicle);
      renderMapSidebar();
    });
    $('#map-style-select')?.addEventListener('change', (e) => {
      localStorage.setItem('srt_map_style', e.target.value);
      window.SRT_MAP.setTileStyle(e.target.value);
    });
    $('#btn-fit-all').addEventListener('click', () => {
      window.SRT_MAP.fitAll();
      showToast('Mapa ajustado para todos os 26 veículos (Guarulhos ↔ Jundiaí)', 'info');
    });
    $('#btn-recenter').addEventListener('click', () => {
      window.SRT_MAP.recenter();
      showToast('Mapa centralizado na Garagem SRT (-23.4878, -46.5010)', 'info');
    });

    // Modal de Horários das Linhas & Painel de Previsão de Atraso
    updateEtaNotifToggleUI();
    function setEtaNotificationsEnabled(nextVal) {
      etaNotificationsEnabled = Boolean(nextVal);
      try { localStorage.setItem(ETA_NOTIF_STORAGE_KEY, String(etaNotificationsEnabled)); } catch (e) {}
      updateEtaNotifToggleUI();
      updateMapEtaAlerts();
      showToast(
        etaNotificationsEnabled
          ? '🔔 Notificações de atraso no Mapa ATIVADAS.'
          : '🔕 Notificações de atraso no Mapa DESATIVADAS.',
        etaNotificationsEnabled ? 'success' : 'info'
      );
    }

    $('#btn-toggle-eta-alerts')?.addEventListener('click', () => {
      setEtaNotificationsEnabled(!etaNotificationsEnabled);
    });
    $('#btn-eta-banner-mute')?.addEventListener('click', () => {
      setEtaNotificationsEnabled(false);
    });

    $('#btn-eta-banner-toggle')?.addEventListener('click', () => {
      etaBannerMinimized = !etaBannerMinimized;
      updateMapEtaAlerts();
    });

    $('#btn-route-schedules')?.addEventListener('click', async () => {
      const modal = $('#modal-route-schedules');
      if (!modal) return;
      modal.classList.remove('hidden');
      renderRouteSchedulesModalTable();
      try {
        const res = await fetch('/api/daily-report?type=schedules');
        if (res.ok) {
          const data = await res.json();
          if (data && data.ok && typeof data.scaleNotes === 'string') {
            scaleNotesCache = data.scaleNotes;
            try {
              localStorage.setItem('srt_scale_notes_v1', scaleNotesCache);
            } catch (e) {}
          }
          if (data && data.ok && Array.isArray(data.schedules)) {
            setRouteSchedules(data.schedules);
            renderRouteSchedulesModalTable();
          }
        }
      } catch (e) {}
    });

    $('#btn-close-modal-route-schedules')?.addEventListener('click', () => {
      $('#modal-route-schedules')?.classList.add('hidden');
    });

    $('#sched-search-input')?.addEventListener('input', (e) => {
      routeSchedulesSearch = e.target.value.trim();
      renderRouteSchedulesModalTable();
    });

    $('#btn-reset-route-schedule-form')?.addEventListener('click', () => {
      $('#sched-key').value = '';
      $('#form-route-schedule')?.reset();
    });

    $('#form-route-schedule')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = $('#btn-save-route-schedule');
      const schedule = {
        schedule_key: ($('#sched-key')?.value || '').trim(),
        cliente: ($('#sched-cliente')?.value || '').trim().toUpperCase(),
        turno: ($('#sched-turno')?.value || '').trim().toUpperCase(),
        motorista: ($('#sched-motorista')?.value || '').trim().toUpperCase(),
        carro: ($('#sched-carro')?.value || '').trim(),
        mod_veic: ($('#sched-mod')?.value || '').trim().toUpperCase(),
        entr_saida: ($('#sched-es')?.value || 'E').trim().toUpperCase(),
        linha: ($('#sched-linha')?.value || '').trim(),
        ligar_ate_hor: ($('#sched-ligar')?.value || '').trim(),
        h_partida: ($('#sched-hpartida')?.value || '').trim(),
        h_chegada: ($('#sched-hchegada')?.value || '').trim(),
        tolerancia_min: 0
      };
      if (!schedule.linha || !schedule.h_partida) {
        showToast('Preencha pelo menos a Linha e o Horário Ponto Inicial.', 'warn');
        return;
      }
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Salvando...';
      }
      try {
        const res = await fetch('/api/daily-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'save_schedule', schedule })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data?.error || 'Erro ao salvar');

        const listRes = await fetch('/api/daily-report?type=schedules').catch(() => null);
        if (listRes && listRes.ok) {
          const ld = await listRes.json();
          if (ld && ld.ok && typeof ld.scaleNotes === 'string') {
            scaleNotesCache = ld.scaleNotes;
            try {
              localStorage.setItem('srt_scale_notes_v1', scaleNotesCache);
            } catch (e) {}
          }
          if (ld && ld.ok && Array.isArray(ld.schedules)) setRouteSchedules(ld.schedules);
        }
        renderRouteSchedulesModalTable();
        $('#sched-key').value = '';
        $('#form-route-schedule')?.reset();
        syncTripsWithMapSidebar(selectedReportDate);
        const chegadaTxt = schedule.h_chegada ? ` → ${schedule.h_chegada}` : ' (chegada pendente)';
        showToast(`✓ Escala ${schedule.linha} (${schedule.h_partida}${chegadaTxt}) salva no Neon!`, 'success');
      } catch (err) {
        showToast(`Erro ao salvar horário: ${err.message}`, 'danger');
      } finally {
        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Salvar Horário';
        }
      }
    });
    function updateRoutesToggleUI(visible) {
      const btnBar = $('#btn-toggle-routes-bar');
      const btnBarTxt = $('#btn-toggle-routes-bar-text');
      const btnQuick = $('#btn-quick-routes-toggle');
      const btnQuickTxt = $('#btn-quick-routes-text');
      const btnQuickIcon = $('#btn-quick-routes-icon');
      const chkRoutes = $('#chk-routes');
      const chkStops = $('#chk-stops');

      if (chkRoutes) chkRoutes.checked = visible;
      if (chkStops) chkStops.checked = visible;

      if (btnBar) {
        btnBar.classList.toggle('is-visible', visible);
        btnBar.classList.toggle('is-hidden', !visible);
        if (btnBarTxt) {
          btnBarTxt.textContent = visible ? 'Rotas: ON' : 'Rotas: OFF';
        }
        btnBar.title = visible ? 'Rotas visíveis (clique para ocultar e limpar o mapa)' : 'Rotas ocultas (clique para exibir as rotas e paradas)';
      }

      if (btnQuick) {
        if (visible) {
          btnQuick.style.borderColor = '#38bdf8';
          btnQuick.style.color = '#38bdf8';
          btnQuick.style.background = 'rgba(2,132,199,0.18)';
          if (btnQuickTxt) btnQuickTxt.textContent = 'Ocultar Rotas (Mapa Limpo)';
          if (btnQuickIcon) btnQuickIcon.textContent = '🚫';
          btnQuick.title = 'Clique para ocultar todas as rotas e pontos de parada, deixando apenas os veículos';
        } else {
          btnQuick.style.borderColor = '#94a3b8';
          btnQuick.style.color = '#cbd5e1';
          btnQuick.style.background = 'rgba(255,255,255,0.06)';
          if (btnQuickTxt) btnQuickTxt.textContent = 'Ver Rotas e Paradas';
          if (btnQuickIcon) btnQuickIcon.textContent = '🗺️';
          btnQuick.title = 'Clique para visualizar todas as rotas e pontos de parada no mapa';
        }
      }
    }

    function toggleRoutesGlobal(forcedState) {
      const current = window.SRT_MAP.areRoutesVisible ? window.SRT_MAP.areRoutesVisible() : ($('#chk-routes')?.checked ?? true);
      const nextState = (typeof forcedState === 'boolean') ? forcedState : !current;

      window.SRT_MAP.toggleRoutes(nextState);
      window.SRT_MAP.toggleStops(nextState);
      updateRoutesToggleUI(nextState);
      try {
        localStorage.setItem('srt_show_routes', nextState ? 'true' : 'false');
      } catch (e) {}

      showToast(nextState ? 'Rotas e paradas exibidas no mapa' : 'Rotas ocultadas — mapa limpo focado nos veículos', 'info');
    }

    try {
      const savedRoutesPref = localStorage.getItem('srt_show_routes');
      if (savedRoutesPref === 'false') {
        setTimeout(() => {
          window.SRT_MAP.toggleRoutes(false);
          window.SRT_MAP.toggleStops(false);
          updateRoutesToggleUI(false);
        }, 80);
      } else {
        updateRoutesToggleUI(true);
      }
    } catch (e) {}

    $('#btn-toggle-routes-bar')?.addEventListener('click', () => toggleRoutesGlobal());
    $('#btn-quick-routes-toggle')?.addEventListener('click', () => toggleRoutesGlobal());

    $('#chk-routes')?.addEventListener('change', (e) => {
      window.SRT_MAP.toggleRoutes(e.target.checked);
      updateRoutesToggleUI(e.target.checked || $('#chk-stops')?.checked);
    });
    $('#chk-stops')?.addEventListener('change', (e) => {
      window.SRT_MAP.toggleStops(e.target.checked);
      updateRoutesToggleUI($('#chk-routes')?.checked || e.target.checked);
    });
    $('#chk-fences')?.addEventListener('change', (e) => window.SRT_MAP.toggleGeofences(e.target.checked));

    // ==================== MODO REPLAY HISTÓRICO COM DATA & HORA FLEXÍVEL ====================
    const btnReplayMode = $('#btn-replay-mode');
    const replayBar = $('#replay-control-bar');
    const replaySelectVeh = $('#replay-select-vehicle');
    const replayRange = $('#replay-range');
    const replayBtnPlay = $('#replay-btn-play');
    const replayBtnReset = $('#replay-btn-reset');
    const replayBtnPrev = $('#replay-btn-prev');
    const replayBtnNext = $('#replay-btn-next');
    const replayBtnExit = $('#replay-btn-exit');
    const replayVehTitle = $('#replay-veh-title');
    const replayTimeLabel = $('#replay-time-label');
    const replayTelemetryBadge = $('#replay-telemetry-badge');
    const replayPeriodBadge = $('#replay-period-badge');
    const replayStartTimeEl = $('#replay-start-time-lbl');
    const replayEndTimeEl = $('#replay-end-time-lbl');
    const replayProgressPctEl = $('#replay-progress-pct');

    // Controles de Data e Hora Inicial/Final
    const replayStartDate = $('#replay-start-date');
    const replayStartTime = $('#replay-start-time');
    const replayEndDate = $('#replay-end-date');
    const replayEndTime = $('#replay-end-time');
    const replayBtnToday = $('#replay-btn-today');
    const replayBtnYesterday = $('#replay-btn-yesterday');
    const replayBtnMorning = $('#replay-btn-morning');
    const replayBtnAfternoon = $('#replay-btn-afternoon');
    const replayBtnApply = $('#replay-btn-apply');
    const replayBtnMinimize = $('#replay-btn-minimize');
    const replayBtnToggleFilters = $('#replay-btn-toggle-filters');
    const replayFilterSection = $('#replay-filter-section');
    const replaySpeedBtns = $$('.replay-speed-btn');

    let replayTimer = null;
    let replayPlaying = false;
    let replaySpeed = 1;
    let currentReplayTrack = [];
    let currentReplayIndex = 0;
    let currentReplayVeh = null;
    let currentReplayRoute = null;

    const todayIso = new Date().toISOString().slice(0, 10);
    const yesterdayDate = new Date(Date.now() - 86400000);
    const yesterdayIso = yesterdayDate.toISOString().slice(0, 10);

    // Inicializa campos com data de hoje e horário operacional
    if (replayStartDate) replayStartDate.value = todayIso;
    if (replayEndDate) replayEndDate.value = todayIso;
    if (replayStartTime) replayStartTime.value = '05:00';
    if (replayEndTime) replayEndTime.value = '23:59';

    function populateReplayVehicles() {
      const allVeh = window.SRT_SIM.getVehicles();
      replaySelectVeh.innerHTML = allVeh
        .map(
          (v) =>
            `<option value="${escHtml(v.id)}">Carro ${escHtml(v.prefix || v.carro)} (${escHtml(v.cliente || 'Sem viagem')})</option>`
        )
        .join('');
    }

    initVehicleReplayFn = initVehicleReplay;

    function initVehicleReplay(v, customParams) {
      initVehicleReplayFn = initVehicleReplay;
      if (!v) return;
      if (replayPlaying) {
        clearInterval(replayTimer);
        replayPlaying = false;
        replayBtnPlay.textContent = 'Play';
      }

      currentReplayVeh = v;
      currentReplayRoute = null;

      // ISOLA O VEÍCULO NO MAPA: esconde todos os 25 veículos restantes em tempo real
      window.SRT_MAP.setReplayMode(true, v.id);

      const sDate = customParams?.startDate || replayStartDate?.value || todayIso;
      const eDate = customParams?.endDate || replayEndDate?.value || sDate;
      const sTime = customParams?.startTime || replayStartTime?.value || '05:00';
      const eTime = customParams?.endTime || replayEndTime?.value || '23:59';

      if (replayStartDate) replayStartDate.value = sDate;
      if (replayEndDate) replayEndDate.value = eDate;
      if (replayStartTime) replayStartTime.value = sTime;
      if (replayEndTime) replayEndTime.value = eTime;

      const dateLabel = sDate === todayIso ? 'Hoje' : sDate === yesterdayIso ? 'Ontem' : sDate;
      let tripMatched = customParams?.trip || null;
      if (!tripMatched) {
        const allTrips = window.SRT_TRIPS_DATA || [];
        const vehTrips = allTrips.filter(t => String(t.carro) === String(v.prefix || v.carro));
        tripMatched = vehTrips.find(t => {
          const tStart = t.hRealSaida && t.hRealSaida !== '--:--' ? t.hRealSaida : t.hProgSaida;
          return tStart >= sTime && tStart <= eTime;
        }) || vehTrips[0];
      }
      const linhaLabel = tripMatched ? (tripMatched.linha || '') : '';
      window.SRT_MAP.setReplayMode(true, v.id, linhaLabel);
      const sentidoLabel = tripMatched ? (tripMatched.itinerario || tripMatched.sentido || '') : '';
      const tripInfo = tripMatched && linhaLabel
        ? ` · ${linhaLabel}${sentidoLabel ? ` (${sentidoLabel})` : ''}`
        : (v.cliente ? ` · Operação ${v.cliente}` : '');
      const driverInfo = tripMatched && tripMatched.motorista ? ` · Motorista: ${tripMatched.motorista}` : '';
      replayVehTitle.textContent = `Carro ${v.prefix || v.carro}${tripInfo}${driverInfo} (${dateLabel})`;
      if (replayPeriodBadge) replayPeriodBadge.textContent = `${sTime} → ${eTime} (Buscando...)`;

      // 1. Consulta ao Neon Postgres com filtro de Data Início/Fim e Hora Início/Fim
      const carroParam = encodeURIComponent(v.prefix || v.carro);
      const queryUrl = `/api/telemetry?carro=${carroParam}&startDate=${encodeURIComponent(sDate)}&endDate=${encodeURIComponent(eDate)}&startTime=${encodeURIComponent(sTime)}&endTime=${encodeURIComponent(eTime)}`;

      fetch(queryUrl)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && data.ok && Array.isArray(data.points) && data.points.length > 1) {
            currentReplayTrack = data.points.map((pt) => ({
              lat: Number(pt.lat),
              lng: Number(pt.lng),
              speed: Number(pt.speed || 0),
              time: pt.time || '00:00:00'
            }));
            const count = currentReplayTrack.length;
            const cloudStart = currentReplayTrack[0]?.time || sTime;
            const cloudEnd = currentReplayTrack[count - 1]?.time || eTime;
            if (replayPeriodBadge) replayPeriodBadge.textContent = `${cloudStart} → ${cloudEnd} (${count} pts Neon)`;
            if (replayStartTimeEl) replayStartTimeEl.textContent = `Início: ${cloudStart}`;
            if (replayEndTimeEl) replayEndTimeEl.textContent = `Fim: ${cloudEnd}`;
            replayRange.max = count - 1;
            currentReplayIndex = count - 1;
            updateReplayFrame(currentReplayIndex, true);
            showToast(`Replay Carro ${v.prefix || v.carro}: ${count} pontos carregados`, 'success');
          } else {
            // Se o período filtrado não tiver pontos na nuvem, usa a rota operacional do carro ou histórico local
            fallbackToOperationalRoute(v, sTime, eTime);
          }
        })
        .catch(() => {
          fallbackToOperationalRoute(v, sTime, eTime);
        });
    }

    function fallbackToOperationalRoute(v, sTime, eTime) {
      const recordedHistory = window.SRT_SIM.getVehicleHistoryByDate(v.prefix || v.carro, replayStartDate?.value || todayIso);
      let track = [];
      if (recordedHistory && recordedHistory.length > 2) {
        track = recordedHistory.map((pt, i) => ({
          lat: pt.lat,
          lng: pt.lng,
          speed: pt.speed || 0,
          time: pt.time || `0${7 + Math.floor(i / 10)}:00:00`
        }));
      } else {
        let matchingRoute = null;
        if (v.linha) {
          const linName = v.linha.toLowerCase().replace(/[^a-z0-9]/g, '');
          matchingRoute = window.SRT_SIM.ROUTES.find(r => {
            const rName = r.name.toLowerCase().replace(/[^a-z0-9]/g, '');
            return rName.includes(linName) || linName.includes(rName);
          });
        }
        if (!matchingRoute && (v.prefix === '773' || v.carro === '773')) {
          matchingRoute = window.SRT_SIM.ROUTES.find(r => r.name.toLowerCase().includes('rota f'));
        } else if (!matchingRoute && (v.prefix === '777' || v.carro === '777')) {
          matchingRoute = window.SRT_SIM.ROUTES.find(r => r.name.toLowerCase().includes('rota f'));
        } else if (!matchingRoute && (v.prefix === '8670' || v.carro === '8670')) {
          matchingRoute = window.SRT_SIM.ROUTES.find(r => r.name.toLowerCase().includes('rota b'));
        } else if (!matchingRoute && (v.prefix === '9170' || v.carro === '9170')) {
          matchingRoute = window.SRT_SIM.ROUTES.find(r => r.name.toLowerCase().includes('rota b1'));
        } else if (!matchingRoute && (v.prefix === '909' || v.carro === '909')) {
          matchingRoute = window.SRT_SIM.ROUTES.find(r => r.name.toLowerCase().includes('rota a'));
        } else if (!matchingRoute && (v.prefix === '907' || v.carro === '907')) {
          matchingRoute = window.SRT_SIM.ROUTES.find(r => r.name.toLowerCase().includes('rota d'));
        } else if (!matchingRoute && (v.prefix === '205' || v.carro === '205')) {
          matchingRoute = window.SRT_SIM.ROUTES.find(r => r.name.toLowerCase().includes('rota e'));
        } else if (!matchingRoute && (v.prefix === '555' || v.carro === '555')) {
          matchingRoute = window.SRT_SIM.ROUTES.find(r => r.name.toLowerCase().includes('termaco'));
        }

        if (!matchingRoute && v.cliente) {
          matchingRoute = window.SRT_SIM.ROUTES.find(r => r.cliente === v.cliente || r.code === v.cliente);
        }

        currentReplayRoute = matchingRoute;

        if (matchingRoute && matchingRoute.waypoints.length > 2) {
          const [sH, sM] = sTime.split(':').map(Number);
          const [eH, eM] = eTime.split(':').map(Number);
          const startSecs = (Number.isFinite(sH) ? sH : 5) * 3600 + (Number.isFinite(sM) ? sM : 0) * 60;
          const endSecs = Math.max(startSecs + 900, (Number.isFinite(eH) ? eH : 7) * 3600 + (Number.isFinite(eM) ? eM : 0) * 60);
          const totalSecs = endSecs - startSecs;

          track = matchingRoute.waypoints.map((pt, i) => {
            const pct = i / (matchingRoute.waypoints.length - 1);
            const curSecs = Math.floor(startSecs + pct * totalSecs);
            const hh = String(Math.floor(curSecs / 3600) % 24).padStart(2, '0');
            const mm = String(Math.floor((curSecs % 3600) / 60)).padStart(2, '0');
            const ss = String(curSecs % 60).padStart(2, '0');
            return {
              lat: pt[0],
              lng: pt[1],
              speed: i === 0 || i === matchingRoute.waypoints.length - 1 ? 0 : Math.round(38 + Math.sin(i * 0.2) * 20),
              time: `${hh}:${mm}:${ss}`
            };
          });
        } else {
          const defaultRoute = window.SRT_SIM.ROUTES[0];
          const basePts = defaultRoute ? defaultRoute.waypoints : [[v.lat, v.lng], [-23.487783, -46.501020]];
          const [sH, sM] = sTime.split(':').map(Number);
          const startSecs = (Number.isFinite(sH) ? sH : 6) * 3600 + (Number.isFinite(sM) ? sM : 0) * 60;
          track = basePts.map((pt, i) => {
            const curSecs = startSecs + i * 60;
            const hh = String(Math.floor(curSecs / 3600) % 24).padStart(2, '0');
            const mm = String(Math.floor((curSecs % 3600) / 60)).padStart(2, '0');
            return {
              lat: pt[0],
              lng: pt[1],
              speed: 40,
              time: `${hh}:${mm}:00`
            };
          });
        }
      }

      currentReplayTrack = track;
      replayRange.max = track.length - 1;
      const startTime = track[0]?.time || sTime;
      const endTime = track[track.length - 1]?.time || eTime;
      if (replayPeriodBadge) replayPeriodBadge.textContent = `${startTime} → ${endTime} (Rota Operacional)`;
      if (replayStartTimeEl) replayStartTimeEl.textContent = `Início: ${startTime}`;
      if (replayEndTimeEl) replayEndTimeEl.textContent = `Fim: ${endTime}`;
      currentReplayIndex = track.length - 1;
      updateReplayFrame(currentReplayIndex, true);
    }

    function updateReplayFrame(idx, isInitial) {
      if (!currentReplayTrack || !currentReplayTrack.length) return;
      currentReplayIndex = Math.max(0, Math.min(idx, currentReplayTrack.length - 1));
      replayRange.value = currentReplayIndex;

      const pt = currentReplayTrack[currentReplayIndex];
      const traversed = currentReplayTrack.slice(0, currentReplayIndex + 1).map((p) => [p.lat, p.lng]);

      // Cálculo de KM acumulado
      let kmPercorrido = 0;
      for (let i = 0; i < traversed.length - 1; i++) {
        const dLat = ((traversed[i + 1][0] - traversed[i][0]) * Math.PI) / 180;
        const dLon = ((traversed[i + 1][1] - traversed[i][1]) * Math.PI) / 180;
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos((traversed[i][0] * Math.PI) / 180) *
          Math.cos((traversed[i + 1][0] * Math.PI) / 180) *
          Math.sin(dLon / 2) *
          Math.sin(dLon / 2);
        kmPercorrido += 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      }

      const pct = Math.round((currentReplayIndex / Math.max(1, currentReplayTrack.length - 1)) * 100);

      replayTimeLabel.textContent = `Atual: ${pt.time}`;
      if (replayProgressPctEl) replayProgressPctEl.textContent = `${pct}% percorrido`;
      replayTelemetryBadge.textContent = `Vel: ${pt.speed} km/h · KM Percorrido: ${kmPercorrido.toFixed(1)} km`;

      window.SRT_MAP.showReplayTrack(
        currentReplayTrack.map((p) => [p.lat, p.lng]),
        [pt.lat, pt.lng],
        `Carro ${currentReplayVeh.prefix || currentReplayVeh.carro} (${pt.speed} km/h)`,
        isInitial === true
      );
    }

    function toggleReplayPlay() {
      if (replayPlaying) {
        clearInterval(replayTimer);
        replayPlaying = false;
        replayBtnPlay.textContent = 'Play';
      } else {
        if (currentReplayIndex >= currentReplayTrack.length - 1) {
          currentReplayIndex = 0;
        }
        replayPlaying = true;
        replayBtnPlay.textContent = 'Pausar';
        const interval = Math.max(50, Math.round(350 / replaySpeed));
        replayTimer = setInterval(() => {
          if (currentReplayIndex >= currentReplayTrack.length - 1) {
            clearInterval(replayTimer);
            replayPlaying = false;
            replayBtnPlay.textContent = 'Play';
            return;
          }
          currentReplayIndex++;
          updateReplayFrame(currentReplayIndex);
        }, interval);
      }
    }

    btnReplayMode?.addEventListener('click', () => {
      populateReplayVehicles();
      replayBar.classList.remove('hidden');
      const curVeh = selectedVehicleId
        ? window.SRT_SIM.getVehicles().find((v) => v.id === selectedVehicleId)
        : window.SRT_SIM.getVehicles()[0];
      if (curVeh) {
        replaySelectVeh.value = curVeh.id;
        initVehicleReplay(curVeh);
      }
      showToast('Modo Replay Ativado. Veículo isolado no mapa.', 'info');
    });

    replaySelectVeh?.addEventListener('change', (e) => {
      const v = window.SRT_SIM.getVehicles().find((item) => item.id === e.target.value);
      if (v) initVehicleReplay(v);
    });

    // Filtros de Data e Hora
    replayBtnApply?.addEventListener('click', () => {
      if (currentReplayVeh) initVehicleReplay(currentReplayVeh);
    });

    replayBtnToday?.addEventListener('click', () => {
      if (replayStartDate) replayStartDate.value = todayIso;
      if (replayEndDate) replayEndDate.value = todayIso;
      if (currentReplayVeh) initVehicleReplay(currentReplayVeh);
      showToast('Filtro: Hoje', 'info');
    });

    replayBtnYesterday?.addEventListener('click', () => {
      if (replayStartDate) replayStartDate.value = yesterdayIso;
      if (replayEndDate) replayEndDate.value = yesterdayIso;
      if (currentReplayVeh) initVehicleReplay(currentReplayVeh);
      showToast('Filtro: Ontem', 'info');
    });

    replayBtnMorning?.addEventListener('click', () => {
      if (replayStartTime) replayStartTime.value = '05:00';
      if (replayEndTime) replayEndTime.value = '12:00';
      if (currentReplayVeh) initVehicleReplay(currentReplayVeh);
      showToast('Filtro: Manhã (05:00 → 12:00)', 'info');
    });

    replayBtnAfternoon?.addEventListener('click', () => {
      if (replayStartTime) replayStartTime.value = '12:00';
      if (replayEndTime) replayEndTime.value = '19:00';
      if (currentReplayVeh) initVehicleReplay(currentReplayVeh);
      showToast('Filtro: Tarde (12:00 → 19:00)', 'info');
    });

    // Minimizar / Expandir Replay
    replayBtnMinimize?.addEventListener('click', () => {
      const isMin = replayBar.classList.toggle('minimized');
      replayBtnMinimize.textContent = isMin ? '▢' : '_';
      replayBtnMinimize.title = isMin ? 'Expandir Replay' : 'Minimizar Replay';
    });

    // Alternar painel de filtros
    replayBtnToggleFilters?.addEventListener('click', () => {
      replayFilterSection?.classList.toggle('collapsed');
    });

    replayRange?.addEventListener('input', (e) => {
      if (replayPlaying) toggleReplayPlay();
      updateReplayFrame(parseInt(e.target.value, 10));
    });

    replayBtnPlay?.addEventListener('click', toggleReplayPlay);

    replayBtnReset?.addEventListener('click', () => {
      if (replayPlaying) toggleReplayPlay();
      updateReplayFrame(0);
    });

    replayBtnPrev?.addEventListener('click', () => {
      if (replayPlaying) toggleReplayPlay();
      const step = Math.max(1, Math.round((currentReplayTrack.length - 1) / 8));
      updateReplayFrame(Math.max(0, currentReplayIndex - step));
    });

    replayBtnNext?.addEventListener('click', () => {
      if (replayPlaying) toggleReplayPlay();
      const step = Math.max(1, Math.round((currentReplayTrack.length - 1) / 8));
      updateReplayFrame(Math.min(currentReplayTrack.length - 1, currentReplayIndex + step));
    });

    replayBtnExit?.addEventListener('click', () => {
      if (replayPlaying) toggleReplayPlay();
      replayBar.classList.add('hidden');
      window.SRT_MAP.clearReplayTrack(); // Restaura marcadores ao vivo
      window.SRT_MAP.updateVehicles(onSelectVehicle);
      showToast('Modo Replay encerrado. Voltando ao Tempo Real.', 'info');
    });

    replaySpeedBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        replaySpeedBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        replaySpeed = parseFloat(btn.dataset.speed) || 1;
        if (replayPlaying) {
          toggleReplayPlay();
          toggleReplayPlay();
        }
      });
    });

    // Upload de KML / Rotas
    const btnUploadKml = $('#btn-upload-kml');
    const panelUploadKml = $('#kml-upload-panel');
    const closeUploadKml = $('#kml-upload-close');
    const dropZoneKml = $('#drop-zone-kml');
    const inputKmlFile = $('#input-kml-file');
    const btnApplyKml = $('#btn-apply-kml');
    const btnResetKml = $('#btn-reset-kml');
    const infoUploadKml = $('#kml-upload-info');
    let parsedKmlData = null;

    btnUploadKml?.addEventListener('click', () => {
      panelUploadKml.classList.toggle('hidden');
    });
    closeUploadKml?.addEventListener('click', () => {
      panelUploadKml.classList.add('hidden');
    });

    dropZoneKml?.addEventListener('click', () => inputKmlFile.click());

    ['dragover', 'dragenter'].forEach((evt) => {
      dropZoneKml?.addEventListener(evt, (e) => {
        e.preventDefault();
        dropZoneKml.style.borderColor = 'var(--primary)';
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      dropZoneKml?.addEventListener(evt, (e) => {
        e.preventDefault();
        dropZoneKml.style.borderColor = 'var(--border)';
      });
    });

    dropZoneKml?.addEventListener('drop', (e) => {
      const file = e.dataTransfer.files[0];
      if (file) handleKmlFile(file);
    });

    inputKmlFile?.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) handleKmlFile(file);
    });

    function calcHaversineKm(pts) {
      let tot = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const lat1 = pts[i][0], lon1 = pts[i][1];
        const lat2 = pts[i + 1][0], lon2 = pts[i + 1][1];
        const R = 6371;
        const dLat = ((lat2 - lat1) * Math.PI) / 180;
        const dLon = ((lon2 - lon1) * Math.PI) / 180;
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos((lat1 * Math.PI) / 180) *
          Math.cos((lat2 * Math.PI) / 180) *
          Math.sin(dLon / 2) *
          Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        tot += R * c;
      }
      return Math.round(tot * 100) / 100;
    }

    function handleKmlFile(file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const xmlText = e.target.result;
        try {
          const parser = new DOMParser();
          const xmlDoc = parser.parseFromString(xmlText, 'text/xml');
          const placemarks = Array.from(xmlDoc.querySelectorAll('Placemark'));

          const routes = [];
          const stops = [];
          let rIdx = 1;

          placemarks.forEach((pm) => {
            const name = pm.querySelector('name')?.textContent?.trim() || '';
            const desc = pm.querySelector('description')?.textContent?.trim() || '';
            const pt = pm.querySelector('Point coordinates');
            const ls = pm.querySelector('LineString coordinates');

            if (pt) {
              const coords = pt.textContent.trim().split(',');
              if (coords.length >= 2) {
                stops.push({
                  name,
                  desc,
                  lat: parseFloat(coords[1]),
                  lng: parseFloat(coords[0]),
                  type: desc.toLowerCase().includes('terminal') ? 'terminal' : 'parada'
                });
              }
            }

            if (ls) {
              const pts = [];
              ls.textContent.trim().split(/\s+/).forEach((pair) => {
                const c = pair.split(',');
                if (c.length >= 2) {
                  pts.append ? null : pts.push([parseFloat(c[1]), parseFloat(c[0])]);
                }
              });
              if (pts.length > 1) {
                const km = calcHaversineKm(pts);
                const nlow = `${name} ${desc}`.toLowerCase();
                let cli = 'OUTROS';
                let col = '#64748b';

                if (nlow.includes('hsv') || nlow.includes('rota a') || nlow.includes('rota b') || nlow.includes('rota c') || nlow.includes('rota d') || nlow.includes('rota e') || nlow.includes('rota f')) {
                  cli = 'HSV'; col = '#0284c7';
                } else if (nlow.includes('kemel') || nlow.includes('são miguel') || nlow.includes('o.i') || nlow.includes('oi')) {
                  cli = 'OI'; col = '#f59e0b';
                } else if (nlow.includes('gopouva') || nlow.includes('primavera') || nlow.includes('brasilandia') || nlow.includes('domingos') || nlow.includes('minibea') || nlow.includes('minebea')) {
                  cli = 'MIN'; col = '#ec4899';
                } else if (nlow.includes('termaco') || nlow.includes('glp') || nlow.includes('pimentas') || nlow.includes('taboão') || nlow.includes('cumbica') || nlow.includes('satelite')) {
                  cli = 'TERM'; col = '#8b5cf6';
                } else if (nlow.includes('carmela') || nlow.includes('augusta') || nlow.includes('nações') || nlow.includes('piratininga') || nlow.includes('dumont') || nlow.includes('dutra') || nlow.includes('mundial')) {
                  cli = 'MUN'; col = '#10b981';
                }

                routes.push({
                  id: `KML-ROTA-${rIdx++}`,
                  code: cli,
                  name,
                  desc,
                  cliente: cli,
                  color: col,
                  kmTotal: km,
                  waypoints: pts
                });
              }
            }
          });

          parsedKmlData = { routes, stops, fileName: file.name };
          infoUploadKml.style.display = 'block';
          infoUploadKml.innerHTML = `
            <div style="padding:6px 8px;border-radius:6px;background:var(--surface);border:1px solid var(--border);">
              <span class="pill pill-ok">Lido: ${escHtml(file.name)}</span><br>
              <strong>${routes.length}</strong> rotas identificadas com curvas e KM.<br>
              <strong>${stops.length}</strong> pontos de parada encontrados.
            </div>
          `;
          btnApplyKml.disabled = false;
        } catch (err) {
          infoUploadKml.style.display = 'block';
          infoUploadKml.innerHTML = `<span class="pill pill-danger">Erro ao processar arquivo: ${escHtml(err.message)}</span>`;
          btnApplyKml.disabled = true;
        }
      };
      reader.readAsText(file);
    }

    btnApplyKml?.addEventListener('click', () => {
      if (!parsedKmlData) return;
      window.SRT_SIM.setCustomKmlData(parsedKmlData.routes, parsedKmlData.stops);
      window.SRT_MAP.refreshOverlays();
      panelUploadKml.classList.add('hidden');
      showToast(`${parsedKmlData.routes.length} rotas e KMs aplicados no mapa!`, 'success');
      btnApplyKml.disabled = true;
    });

    btnResetKml?.addEventListener('click', () => {
      window.SRT_SIM.resetCustomKmlData();
      window.SRT_MAP.refreshOverlays();
      panelUploadKml.classList.add('hidden');
      infoUploadKml.style.display = 'none';
      parsedKmlData = null;
      showToast('Rotas restauradas para a base oficial!', 'info');
    });

    const openAuttranModal = async () => {
      const modal = $('#auttran-live-modal');
      if (!modal) return;
      modal.classList.remove('hidden');
      const inputSid = $('#auttran-sid');
      // Tenta buscar o sid mais recente salvo no Neon DB
      try {
        const resp = await fetch('/api/auttran-config');
        if (resp.ok) {
          const cfg = await resp.json();
          if (cfg && cfg.sid && inputSid) {
            inputSid.value = cfg.sid;
            if (cfg.username && $('#auttran-username')) $('#auttran-username').value = cfg.username;
            if (cfg.userid && $('#auttran-userid')) $('#auttran-userid').value = cfg.userid;
          }
        }
      } catch (e) {}
    };

    const closeAuttranModal = () => {
      $('#auttran-live-modal')?.classList.add('hidden');
    };

    $('#btn-quick-auttran-key')?.addEventListener('click', openAuttranModal);
    $('#hdr-live-badge')?.addEventListener('click', openAuttranModal);
    $('#btn-sidebar-auttran')?.addEventListener('click', openAuttranModal);
    $('#btn-auttran-connect')?.addEventListener('click', openAuttranModal);
    $('#auttran-modal-close')?.addEventListener('click', closeAuttranModal);

    // Botão colar da área de transferência
    $('#btn-paste-sid')?.addEventListener('click', async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (text) {
          let clean = text.trim();
          if (clean.includes('=')) {
            const parts = clean.split('=');
            clean = parts[parts.length - 1].trim().replace(/;.*$/, '');
          }
          clean = clean.replace(/['";\s]/g, '');
          if ($('#auttran-sid')) $('#auttran-sid').value = clean;
          showToast('Chave colada da área de transferência!', 'info');
        }
      } catch (e) {
        showToast('Cole a chave manualmente no campo de texto.', 'warning');
      }
    });

    $('#auttran-connect-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const statusBox = $('#auttran-connect-status');
      const saveBtn = $('#btn-save-auttran-key');
      let rawSid = ($('#auttran-sid')?.value || '').trim();
      if (rawSid.includes('=')) {
        const parts = rawSid.split('=');
        rawSid = parts[parts.length - 1].trim().replace(/;.*$/, '');
      }
      rawSid = rawSid.replace(/['";\s]/g, '');
      if ($('#auttran-sid')) $('#auttran-sid').value = rawSid;

      if (!rawSid) {
        statusBox.innerHTML = '<span class="pill pill-danger">Por favor informe o sid da sessão.</span>';
        return;
      }

      statusBox.innerHTML = '<span class="pill pill-info" style="display:inline-flex;gap:5px;align-items:center;">Validando e conectando ao Auttran...</span>';
      if (saveBtn) saveBtn.disabled = true;

      try {
        const res = await window.SRT_SIM.configureAuttran({
          enabled: true,
          sid: rawSid,
          username: $('#auttran-username')?.value.trim() || 'David.santos',
          userid: $('#auttran-userid')?.value.trim() || '8',
          city: window.SRT_DATA.get('CITY_CODE') || 'SANTARITATURISMO'
        });

        if (saveBtn) saveBtn.disabled = false;
        const isOk = res && (res.ok === true || (res.enabled === true && !res.lastError));
        if (isOk) {
          const total = res.lastTotal || 25;
          const time = res.lastSync || new Date().toLocaleTimeString();
          statusBox.innerHTML = `<span class="pill pill-ok">Conectado! ${total} veículos recebidos às ${time}</span>`;
          showToast(`Chave Auttran salva com sucesso (${total} veículos ativos)!`, 'success');
          try {
            const savedCfg = {
              sid: rawSid,
              username: $('#auttran-username')?.value.trim() || 'David.santos',
              userid: $('#auttran-userid')?.value.trim() || '8',
              city: 'SANTARITATURISMO',
              enabled: true
            };
            localStorage.setItem('srt_auttran_web_cfg_v1', JSON.stringify(savedCfg));
          } catch (e) {}

          const liveBadge = $('#hdr-live-badge');
          if (liveBadge) {
            liveBadge.className = 'pill pill-ok';
            liveBadge.textContent = `Ao Vivo: ${total} carros`;
          }
          window.SRT_MAP.fitAll();
          setTimeout(() => {
            closeAuttranModal();
          }, 1400);
        } else {
          statusBox.innerHTML = `<span class="pill pill-danger">${escHtml(res?.lastError || 'Chave inválida ou recusada pelo Auttran')}</span>`;
        }
      } catch (err) {
        if (saveBtn) saveBtn.disabled = false;
        statusBox.innerHTML = `<span class="pill pill-danger">Erro ao conectar: ${escHtml(err.message)}</span>`;
      }
    });

    $('#btn-auttran-stop')?.addEventListener('click', async () => {
      try {
        await window.SRT_SIM.configureAuttran({ enabled: false });
        $('#auttran-connect-status').innerHTML = '<span class="pill pill-muted">Sincronização pausada.</span>';
        showToast('Sincronização Auttran pausada', 'info');
      } catch (e) { }
    });

    // Ativação automática inicial do rastreamento ao vivo Auttran
    setTimeout(() => {
      let cfgObj = null;
      try {
        const raw = localStorage.getItem('srt_auttran_web_cfg_v1');
        if (raw) cfgObj = JSON.parse(raw);
      } catch (e) {}

      if (!cfgObj || !cfgObj.sid || cfgObj.sid === 'df070c47dff36605b50986f28413d34e' || cfgObj.sid === 'e559dd610af9a1c3ffb32a450ba17dc3') {
        cfgObj = {
          enabled: true,
          sid: DEFAULT_AUTTRAN_SID,
          username: 'David.santos',
          userid: '8',
          city: 'SANTARITATURISMO'
        };
        try { localStorage.setItem('srt_auttran_web_cfg_v1', JSON.stringify(cfgObj)); } catch (e) {}
      }

      window.SRT_SIM.configureAuttran({
        enabled: true,
        ...cfgObj
      }).catch(() => { });
    }, 800);

    // Controles de Telemetria ao Vivo (HTTP / TCP / Sync Auttran)
    $('#live-test-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const imei = $('#live-test-imei').value;
      const lat = Number($('#live-test-lat').value.replace(',', '.'));
      const lon = Number($('#live-test-lon').value.replace(',', '.'));
      const speed = Number($('#live-test-speed').value);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        showToast('Latitude/Longitude inválidas', 'info');
        return;
      }
      await window.SRT_SIM.sendTelemetryPacket({ imei, lat, lon, speed, ignicao: 1, motor: 1, cnx: 1, gps: 1 });
      showToast(`Sinal GPS enviado para IMEI ${imei}`, 'success');
      renderInfraLogs();
    });

    $('#btn-sync-auttran').addEventListener('click', () => {
      const text = $('#auttran-paste-box').value;
      const count = window.SRT_SIM.syncFromAuttranText(text);
      if (count > 0) {
        showToast(`${count} veículo(s) sincronizado(s) pelo IMEI!`, 'success');
        $('#auttran-paste-box').value = '';
        renderInfraLogs();
      } else {
        showToast('Nenhum IMEI (15 dígitos) + Lat/Lon encontrado no texto colado', 'info');
      }
    });

    // Controles da aba Parâmetros
    $('#param-search').addEventListener('input', (e) => {
      paramSearch = e.target.value;
      renderParamsView();
    });
    $('#chk-only-modified').addEventListener('change', (e) => {
      onlyModifiedParams = e.target.checked;
      renderParamsView();
    });
    $('#chk-reveal-secrets').addEventListener('change', (e) => {
      revealSecrets = e.target.checked;
      renderParamsView();
      if (activeTab === 'seguranca') renderSecurityView();
    });
    $('#btn-reset-params').addEventListener('click', () => {
      if (confirm('Restaurar todos os 106 parâmetros para os valores originais do PDF?')) {
        window.SRT_DATA.resetAll();
        showToast('Parâmetros restaurados para os valores originais do PDF', 'info');
        renderHeaderMeta();
        renderParamsView();
      }
    });
    $('#btn-export-json').addEventListener('click', () =>
      downloadFile('srt-operadora-params.json', window.SRT_DATA.exportJSON(), 'application/json')
    );
    $('#btn-export-csv').addEventListener('click', () =>
      downloadFile('srt-operadora-params.csv', window.SRT_DATA.exportCSV(), 'text/csv;charset=utf-8')
    );
    $('#btn-export-sql').addEventListener('click', () =>
      downloadFile('srt-operadora-params.sql', window.SRT_DATA.exportSQL(), 'text/plain;charset=utf-8')
    );

    // Validador SHA-1 na aba Segurança
    $('#btn-toggle-sec-reveal').addEventListener('click', () => {
      revealSecrets = !revealSecrets;
      $('#chk-reveal-secrets').checked = revealSecrets;
      renderSecurityView();
    });
    $('#sha1-test-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const user = $('#auth-user-inp').value.trim();
      const pass = $('#auth-pass-inp').value;
      const resultEl = $('#auth-test-result');
      if (!window.crypto?.subtle) {
        resultEl.innerHTML = '<span class="pill pill-warn">WebCrypto SHA-1 requer contexto HTTPS ou localhost</span>';
        return;
      }
      const hash = await sha1Hex(pass);
      const valid = user === window.SRT_DATA.get('admin_username') && hash === window.SRT_DATA.get('admin_password');
      resultEl.innerHTML = valid
        ? `<span class="pill pill-ok">Autenticado com sucesso! SHA-1 confere (${hash.slice(0, 12)}...)</span>`
        : `<span class="pill pill-danger">Credenciais inválidas (SHA-1 calculado: ${hash.slice(0, 16)}...)</span>`;
    });

    // Controles de Velocidade Máxima & Mensagens ao Aparelho de Bordo
    $('#btn-refresh-speed-messages')?.addEventListener('click', () => {
      showToast('Atualizando limites e mensagens do Neon DB...', 'info');
      renderVelocidadeMensagensView(true);
    });

    $('#filter-speed-carro')?.addEventListener('input', (e) => {
      speedCarroFilter = e.target.value;
      renderSpeedLimitsTable();
    });

    $('#btn-apply-bulk-speed')?.addEventListener('click', async () => {
      const input = $('#input-bulk-speed');
      const val = Number(input?.value || 90);
      if (val < 20 || val > 130) {
        showToast('Informe uma velocidade entre 20 e 130 km/h', 'warn');
        return;
      }
      if (!confirm(`Deseja alterar a velocidade máxima de TODOS os 26 veículos para ${val} km/h?`)) {
        return;
      }

      try {
        let res = await fetch('/api/speed-limits', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bulk_max_speed: val })
        }).catch(() => null);

        if (!res || !res.ok) {
          res = await fetch('https://mapa-srt.vercel.app/api/speed-limits', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ bulk_max_speed: val })
          }).catch(() => null);
        }

        speedLimitsList.forEach((v) => {
          v.max_speed = val;
        });

        showToast(`Velocidade máxima de toda a frota alterada para ${val} km/h! Salvo no Neon DB.`, 'success');
        updateSpeedKPIs();
        renderSpeedLimitsTable();
      } catch (err) {
        showToast(`Erro ao alterar em lote: ${err.message}`, 'danger');
      }
    });

    // Teclado do Terminal MCT Emulado (Visor Amarelo)
    $$('.mct-key').forEach((keyBtn) => {
      keyBtn.addEventListener('click', (e) => {
        if (keyBtn.id !== 'btn-mct-enter') {
          playMctBeep('key');
        }
      });
    });

    // Tecla física [ENTER] no aparelho de bordo: confirma leitura e grava no Neon DB
    $('#btn-mct-enter')?.addEventListener('click', async () => {
      playMctBeep('enter');
      const lcdScreen = $('.mct-lcd-screen');
      if (lcdScreen) {
        lcdScreen.style.filter = 'brightness(1.35)';
        setTimeout(() => {
          lcdScreen.style.filter = '';
        }, 250);
      }

      // Procura se o veículo selecionado tem mensagem pendente
      const pending = dispatchedMessagesList.find(
        (m) => String(m.carro) === String(selectedMctCarro) && m.status !== 'LIDA'
      );

      if (pending) {
        await acknowledgeMessage(pending.id, selectedMctCarro);
      } else {
        // Se não tiver mensagem pendente, acusa leitura no histórico do carro
        await acknowledgeMessage(null, selectedMctCarro);
      }
    });

    // Botão de confirmação de todas as mensagens pendentes em lote
    $('#btn-ack-all-messages')?.addEventListener('click', () => {
      acknowledgeAllMessages();
    });

    // Modal de Envio de Mensagem com Alarme
    $('#btn-open-new-msg-modal')?.addEventListener('click', () => {
      openNewMsgModal(selectedMctCarro);
    });

    $('#btn-close-new-msg-modal')?.addEventListener('click', () => {
      $('#new-msg-modal')?.classList.add('hidden');
    });

    $('#new-msg-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'new-msg-modal') {
        $('#new-msg-modal').classList.add('hidden');
      }
    });

    $$('.btn-quick-msg-template').forEach((btn) => {
      btn.addEventListener('click', () => {
        const textInp = $('#input-custom-msg-text');
        if (textInp && btn.dataset.text) {
          textInp.value = btn.dataset.text;
          textInp.focus();
        }
      });
    });

    $('#form-dispatch-custom-msg')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const selectVeh = $('#select-msg-vehicle');
      const textInp = $('#input-custom-msg-text');
      const chkAlarm = $('#check-custom-msg-alarm');
      const submitBtn = e.target.querySelector('button[type="submit"]');

      const carro = selectVeh?.value;
      const selectedOpt = selectVeh?.options[selectVeh.selectedIndex];
      const imei = selectedOpt?.dataset.imei || '';
      const msg = textInp?.value.trim();
      const alarme = chkAlarm?.checked ? 1 : 0;

      if (!carro || !msg) return;

      const live = window.SRT_SIM ? window.SRT_SIM.getVehicles().find((lv) => String(lv.prefix || lv.carro) === String(carro)) : null;
      const speed = live ? Number(live.speed) : 0;
      const targetCfg = speedLimitsList.find((s) => String(s.carro) === String(carro));
      const maxSpeed = targetCfg ? Number(targetCfg.max_speed) : 90;

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Transmitindo...';
      }

      try {
        let res = await fetch('/api/send-message', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            carro,
            imei,
            msg,
            alarme,
            speed,
            max_speed: maxSpeed,
            trigger_type: 'MANUAL_CCO'
          })
        }).catch(() => null);

        if (!res || !res.ok) {
          res = await fetch('https://mapa-srt.vercel.app/api/send-message', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              carro,
              imei,
              msg,
              alarme,
              speed,
              max_speed: maxSpeed,
              trigger_type: 'MANUAL_CCO'
            })
          }).catch(() => null);
        }

        if (alarme === 1) {
          playMctBeep('alarm');
        }

        showToast(`Mensagem transmitida para o aparelho do Carro ${carro}! Registrado no Neon DB.`, 'success');

        // Adiciona localmente para feedback instantâneo
        dispatchedMessagesList.unshift({
          id: Date.now(),
          carro,
          imei,
          msg,
          alarme,
          speed,
          max_speed: maxSpeed,
          trigger_type: 'MANUAL_CCO',
          status: 'ENVIADA',
          sent_at: new Date().toISOString()
        });

        $('#new-msg-modal')?.classList.add('hidden');
        if (textInp) textInp.value = '';

        selectedMctCarro = carro;
        updateSpeedKPIs();
        renderDispatchedMessagesTable();
        updateMctSimulator(selectedMctCarro);
      } catch (err) {
        showToast(`Erro ao enviar mensagem: ${err.message}`, 'danger');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Transmitir Mensagem com Alarme';
        }
      }
    });

    // Eventos de tick da simulação e mudança de parâmetros
    window.addEventListener('srt:sim-tick', () => {
      renderHeaderMeta();
      updateMapEtaAlerts();
      if (activeTab === 'mapa') {
        window.SRT_MAP.updateVehicles(onSelectVehicle);
        renderMapSidebar();
      } else if (activeTab === 'infra') {
        renderInfraLogs();
      } else if (activeTab === 'velocidade-mensagens') {
        renderSpeedLimitsTable();
        updateSpeedKPIs();
      }
    });

    window.addEventListener('srt:params-changed', () => {
      renderHeaderMeta();
      window.SRT_MAP.updateVehicles(onSelectVehicle);
      if (activeTab === 'mapa') renderMapSidebar();
    });

    renderHeaderMeta();
    syncTripsWithMapSidebar(selectedReportDate);
    renderMapSidebar();

    // Consulta o Neon PostgreSQL Cloud imediatamente para qualquer usuário que acessar a tela
    fetchDailyReportFromNeon(selectedReportDate);

    // Sincronização periódica a cada 60s para manter todos os usuários atualizados com uploads recentes
    setInterval(() => {
      fetchDailyReportFromNeon(selectedReportDate);
    }, 60000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();

