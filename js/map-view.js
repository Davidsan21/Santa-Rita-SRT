/**
 * Gerenciador do Mapa AVL (Leaflet + Fallback Canvas Offline)
 * Centralizado dinamicamente em MAP_CENTER_LATITUDE, MAP_CENTER_LONGITUDE, MAP_INITIAL_ZOOMLEVEL.
 */
window.SRT_MAP = (function () {
  let map = null;
  let tileLayer = null;
  let markers = {};
  let geofenceLayers = [];
  let routeLayers = [];
  let stopLayers = [];
  let tomtomLayer = null;
  let trailPolyline = null;
  let selectedVehicleId = null;
  let showRoutes = true;
  let showStops = true;
  let showGeofences = true;
  let usingFallback = false;
  let currentFilter = 'all';
  let selectedClients = new Set();
  let searchQuery = '';
  let replayModeActive = false;

  function getMapCenter() {
    return {
      lat: window.SRT_DATA.getNum('MAP_CENTER_LATITUDE', -23.487783),
      lng: window.SRT_DATA.getNum('MAP_CENTER_LONGITUDE', -46.5010196),
      zoom: window.SRT_DATA.getNum('MAP_INITIAL_ZOOMLEVEL', 15)
    };
  }

  function getVehiclePalette(v) {
    // Vermelho vibrante: sem sinal (CNX=0, GPS=0 ou AVL > 99H)
    if (v.cnx === 0 || v.gps === 0 || v.avl === '> 99H') {
      return { fill: '#ef4444', inner: '#dc2626', stroke: '#7f1d1d', text: '#ffffff', halo: 'rgba(239,68,68,0.45)' };
    }
    // Verde vivo: ignição ligada
    if (v.ignOn) {
      return { fill: '#16a34a', inner: '#22c55e', stroke: '#052e16', text: '#ffffff', halo: 'rgba(34,197,94,0.38)' };
    }
    // Cinza destacado: ignição desligada
    return { fill: '#64748b', inner: '#94a3b8', stroke: '#1e293b', text: '#ffffff', halo: 'rgba(100,116,139,0.28)' };
  }

  function getVehicleColor(v) {
    return getVehiclePalette(v).fill;
  }

  const TILE_PRESETS = {
    traffic: {
      url: 'https://mt{s}.google.com/vt/lyrs=m,traffic&x={x}&y={y}&z={z}',
      attr: '&copy; Google Maps &middot; Trânsito em Tempo Real | SRT OpsMap',
      subdomains: ['0', '1', '2', '3'],
      cls: ''
    },
    traffic_sat: {
      url: 'https://mt{s}.google.com/vt/lyrs=y,traffic&x={x}&y={y}&z={z}',
      attr: '&copy; Google Maps &middot; Satélite com Trânsito | SRT OpsMap',
      subdomains: ['0', '1', '2', '3'],
      cls: ''
    },
    google_roads: {
      url: 'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
      attr: '&copy; Google Maps | SRT OpsMap',
      subdomains: ['0', '1', '2', '3'],
      cls: ''
    },
    dark: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      attr: '&copy; Esri Dark Canvas | SRT OpsMap',
      subdomains: [],
      cls: 'map-style-dark'
    },
    streets: {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      attr: '&copy; Esri World Street Map | SRT OpsMap',
      subdomains: [],
      cls: ''
    },
    satellite: {
      url: 'https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
      attr: '&copy; Google Maps Satélite | SRT OpsMap',
      subdomains: ['0', '1', '2', '3'],
      cls: ''
    }
  };

  function createBusIcon(v, isSelected) {
    const pal = getVehiclePalette(v);
    const angle = Number(v.bearing) || 0;
    const labelRot = angle > 0 && angle < 180 ? -90 : 90;
    const fontSize = String(v.prefix).length >= 4 ? '11' : '13.5';
    const selGlow = isSelected
      ? `filter:drop-shadow(0 0 8px rgba(14,165,233,1)) drop-shadow(0 5px 10px rgba(0,0,0,0.55));`
      : `filter:drop-shadow(0 0 4px ${pal.halo}) drop-shadow(0 4px 7px rgba(0,0,0,0.48));`;
    const clientText = String(v.cliente || '').trim().toUpperCase();
    const speedText = v.ignOn && v.speed > 0 && v.cnx === 1 ? `${v.speed} km/h` : '';
    const clientStyleMap = {
      HSV: 'background:#2563eb;color:#ffffff;',
      MUN: 'background:#f59e0b;color:#0f172a;',
      MUNDIAL: 'background:#f59e0b;color:#0f172a;',
      TERM: 'background:#9333ea;color:#ffffff;',
      TERMACO: 'background:#9333ea;color:#ffffff;',
      OI: 'background:#eab308;color:#0f172a;',
      MIN: 'background:#ec4899;color:#ffffff;',
      MINEBEA: 'background:#ec4899;color:#ffffff;'
    };
    const clientStyle = clientStyleMap[clientText] || 'background:#334155;color:#ffffff;';
    const etaBadge =
      v.etaInfo && v.etaInfo.isActive && v.etaInfo.isDelayed
        ? `<span style="background:#dc2626;color:#ffffff;padding:1px 5px;border-radius:4px;">⏱ +${v.etaInfo.delayMin}m (${v.etaInfo.etaStr})</span>`
        : v.etaInfo && v.etaInfo.isActive && v.etaInfo.etaStr
        ? `<span style="background:#059669;color:#ffffff;padding:1px 5px;border-radius:4px;">✓ ${v.etaInfo.etaStr}</span>`
        : '';
    const labelHtml =
      clientText || speedText || etaBadge
        ? `<div style="margin-top:-2px;display:inline-flex;align-items:center;gap:4px;padding:2px 6px;border-radius:7px;background:#0f172a;border:1.5px solid #ffffff;color:#fff;font-size:10px;font-weight:800;font-family:'JetBrains Mono',monospace;white-space:nowrap;box-shadow:0 3px 8px rgba(0,0,0,0.45);">${
            clientText ? `<span style="${clientStyle}padding:1px 5px;border-radius:4px;letter-spacing:0.3px;">${clientText}</span>` : ''
          }${speedText ? `<span style="color:#4ade80;">${speedText}</span>` : ''}${etaBadge}</div>`
        : '';

    const busTheme = localStorage.getItem('srt_bus_theme_v1') || 'normal';
    const hatScale = Number(localStorage.getItem('srt_bus_theme_size_v1') || 1.2) || 1.2;
    const wHat = Math.round(34 * hatScale);
    const hHat = Math.round(23 * hatScale);
    const themeOverlayHtml = busTheme === 'natal'
      ? `<svg viewBox="0 0 44 30" width="${wHat}" height="${hHat}" style="position:absolute;top:-5px;left:44%;transform:translateX(-50%) rotate(-10deg);pointer-events:none;z-index:10;filter:drop-shadow(0 2px 3px rgba(0,0,0,0.45));">
          <path d="M12 21 C13 9, 24 2, 34 11 C35 15, 34 19, 32 21 Z M15 11 C11 10, 8 10, 6 12 C8 14, 11 15, 13 18" fill="#dc2626" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>
          <path d="M12 21 C13 9, 24 2, 34 11 C35 15, 34 19, 32 21 Z M15 11 C11 10, 8 10, 6 12 C8 14, 11 15, 13 18" fill="#dc2626" stroke="#7f1d1d" stroke-width="1.2" stroke-linejoin="round"/>
          <circle cx="6" cy="12" r="3.6" fill="#ffffff" stroke="#475569" stroke-width="1.2"/>
          <rect x="10" y="19.5" width="24" height="6" rx="3" fill="#ffffff" stroke="#475569" stroke-width="1.2"/>
        </svg>`
      : busTheme === 'anonovo'
      ? `<span style="position:absolute;top:-4px;right:-4px;font-size:${Math.round(15 * hatScale)}px;pointer-events:none;z-index:5;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.5));">✨</span>`
      : busTheme === 'carnaval'
      ? `<span style="position:absolute;top:-4px;right:-4px;font-size:${Math.round(15 * hatScale)}px;pointer-events:none;z-index:5;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.5));">🎉</span>`
      : '';

    const html = `
      <div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
        <div style="position:relative;width:42px;height:62px;display:flex;align-items:center;justify-content:center;${selGlow}">
          <svg viewBox="0 0 38 60" width="36" height="58" style="position:relative;z-index:1;transform:rotate(${angle}deg);overflow:visible;">
            <!-- Contorno externo branco de alto contraste -->
            <rect x="2.2" y="1.2" width="33.6" height="57.6" rx="6.8" fill="none" stroke="#ffffff" stroke-width="3" />
            <!-- Retrovisores dianteiros -->
            <rect x="0.2" y="7.5" width="3.2" height="2.4" rx="0.8" fill="#ffffff" stroke="${pal.stroke}" stroke-width="0.9" />
            <rect x="34.6" y="7.5" width="3.2" height="2.4" rx="0.8" fill="#ffffff" stroke="${pal.stroke}" stroke-width="0.9" />
            <!-- Carroceria externa -->
            <rect x="3.5" y="2.5" width="31" height="55" rx="5.5" fill="${pal.fill}" stroke="${pal.stroke}" stroke-width="1.8" />
            <!-- Teto interno -->
            <rect x="6.5" y="10.5" width="25" height="39.5" rx="2.5" fill="${pal.inner}" stroke="#ffffff" stroke-width="0.8" stroke-opacity="0.45" />
            <!-- Para-brisa dianteiro -->
            <path d="M6 8 Q19 4.5 32 8 L30.5 11.2 Q19 8.8 7.5 11.2 Z" fill="#090d16" />
            <!-- Saídas/ar no teto -->
            <path d="M13 13.5v2.5M19 13.5v2.5M25 13.5v2.5M13 44v2.5M19 44v2.5M25 44v2.5" stroke="#ffffff" stroke-width="1.2" stroke-opacity="0.38" stroke-linecap="round" />
            <!-- Barra traseira -->
            <rect x="7.5" y="52" width="23" height="2.4" rx="1" fill="#090d16" opacity="0.7" />
            <!-- Número do carro no teto com contorno escuro para leitura máxima -->
            <text x="19" y="30.5" text-anchor="middle" dominant-baseline="central" transform="rotate(${labelRot} 19 30.5)" fill="${pal.text}" stroke="${pal.stroke}" stroke-width="2.6" paint-order="stroke" font-family="'JetBrains Mono',monospace" font-weight="800" font-size="${fontSize}" letter-spacing="-0.3">${v.prefix}</text>
          </svg>
          ${themeOverlayHtml}
        </div>
        ${labelHtml}
      </div>
    `;
    return window.L.divIcon({
      className: 'srt-bus-marker',
      html,
      iconSize: [44, 64],
      iconAnchor: [0, 0]
    });
  }

  function setTileStyle(styleName) {
    if (!map || usingFallback) return;
    let actualName = styleName;
    if (actualName === 'traffic_here' || actualName === 'voyager' || actualName === 'osm' || !TILE_PRESETS[actualName]) {
      actualName = 'traffic';
    }
    if (actualName === 'traffic_here_night') {
      actualName = 'dark';
    }
    const preset = TILE_PRESETS[actualName] || TILE_PRESETS.traffic;
    const container = document.getElementById('srt-map-canvas');
    if (container) {
      container.classList.remove('map-style-clean', 'map-style-dark');
      if (preset.cls) container.classList.add(preset.cls);
    }
    if (!tileLayer || tileLayer._url !== preset.url) {
      if (tileLayer) map.removeLayer(tileLayer);
      const opts = {
        maxZoom: 19,
        attribution: preset.attr,
        referrerPolicy: 'no-referrer',
        keepBuffer: 6,
        updateWhenIdle: false,
        updateWhenZooming: true
      };
      if (preset.subdomains && preset.subdomains.length) opts.subdomains = preset.subdomains;
      tileLayer = window.L.tileLayer(preset.url, opts);
      tileLayer.addTo(map);
    }
  }

  function init(containerId, onSelectVehicle) {
    const container = document.getElementById(containerId);
    if (!container) return;

    if (typeof window.L === 'undefined') {
      usingFallback = true;
      renderCanvasFallback(container, onSelectVehicle);
      return;
    }

    const center = getMapCenter();
    map = window.L.map(containerId, {
      center: [center.lat, center.lng],
      zoom: center.zoom,
      zoomControl: true
    });

    // Mantém sempre o mapa que o operador escolher (padrão: Trânsito Google em Tempo Real)
    // NUNCA mais força o mapa cinza no F5!
    const savedStyle = localStorage.getItem('srt_map_style') || 'traffic';
    setTileStyle(savedStyle);
    const styleSel = document.getElementById('map-style-select');
    if (styleSel) styleSel.value = savedStyle;

    drawOverlays();
    updateVehicles(onSelectVehicle);

    // Observer de redimensionamento contínuo: elimina 100% de cortes e áreas cinzas
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        if (map) map.invalidateSize();
      });
      ro.observe(container);
    }

    window.addEventListener('resize', () => {
      if (map) map.invalidateSize();
    });

    setTimeout(() => { if (map) map.invalidateSize(); }, 80);
    setTimeout(() => { if (map) map.invalidateSize(); }, 250);
    setTimeout(() => { if (map) map.invalidateSize(); }, 600);
    setTimeout(() => { if (map) map.invalidateSize(); }, 1200);
  }

  function setTomTomKey(apiKey) {
    if (!map || usingFallback) return;
    if (tomtomLayer) {
      map.removeLayer(tomtomLayer);
      tomtomLayer = null;
    }
    const clean = String(apiKey || '').trim();
    if (!clean) {
      try { localStorage.removeItem('srt_tomtom_key'); } catch (e) {}
      return;
    }
    try { localStorage.setItem('srt_tomtom_key', clean); } catch (e) {}
    tomtomLayer = window.L.tileLayer(
      `https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${encodeURIComponent(clean)}&thickness=6`,
      { maxZoom: 19, opacity: 0.85, attribution: '&copy; TomTom Traffic' }
    ).addTo(map);
  }

  function drawOverlays() {
    if (!map || usingFallback) return;

    geofenceLayers.forEach((l) => map.removeLayer(l));
    routeLayers.forEach((l) => map.removeLayer(l));
    stopLayers.forEach((l) => map.removeLayer(l));
    geofenceLayers = [];
    routeLayers = [];
    stopLayers = [];

    if (showGeofences) {
      window.SRT_SIM.GEOFENCES.forEach((g) => {
        const color = g.type === 'garagem' ? '#0f172a' : g.type === 'terminal' ? '#0284c7' : '#0d9488';
        const circle = window.L.circle([g.lat, g.lng], {
          radius: g.radius,
          color,
          weight: 2,
          fillColor: color,
          fillOpacity: 0.12,
          dashArray: g.type === 'garagem' ? null : '5, 5'
        }).addTo(map);
        circle.bindPopup(`<strong>${g.name}</strong><br><small>Cerca ${g.id} · Raio ${g.radius}m</small>`);
        geofenceLayers.push(circle);
      });
    }

    let restrictedClients = null;
    try {
      const rawAuth = sessionStorage.getItem('srt_auth_session') || localStorage.getItem('srt_auth_session');
      if (rawAuth) {
        const uAuth = JSON.parse(rawAuth)?.user;
        if (uAuth && uAuth.role !== 'admin') {
          const ac = String(uAuth.allowed_clients || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
          if (ac.length > 0) restrictedClients = new Set(ac);
        }
      }
    } catch (_) {}

    if (showRoutes) {
      window.SRT_SIM.ROUTES.forEach((r) => {
        if (restrictedClients && !restrictedClients.has(String(r.cliente || r.code || '').toUpperCase())) {
          return;
        }
        if (selectedClients.size > 0 && !selectedClients.has(r.cliente)) {
          return;
        }
        const line = window.L.polyline(r.waypoints, {
          color: r.color,
          weight: 3.5,
          opacity: 0.65
        }).addTo(map);
        const kmLabel = r.kmTotal ? ` · <strong>${r.kmTotal} km</strong>` : '';
        line._srtRouteName = r.name || '';
        line._srtRouteCliente = r.cliente || '';
        line.bindPopup(`<strong>[${r.cliente}] ${r.name}</strong>${kmLabel}<br><small>${r.desc || ''}</small>`);
        routeLayers.push(line);
      });
    }

    if (showStops && Array.isArray(window.SRT_SIM.STOPS)) {
      const allowedWaypoints = restrictedClients
        ? window.SRT_SIM.ROUTES
            .filter((r) => restrictedClients.has(String(r.cliente || r.code || '').toUpperCase()))
            .flatMap((r) => r.waypoints || [])
        : null;
      window.SRT_SIM.STOPS.forEach((s) => {
        if (allowedWaypoints) {
          const nearAllowedRoute = allowedWaypoints.some(
            (wp) => Math.abs(s.lat - wp[0]) < 0.0025 && Math.abs(s.lng - wp[1]) < 0.0025
          );
          if (!nearAllowedRoute) return;
        }
        const isTerminal = s.type === 'terminal';
        const isGaragem = s.type === 'garagem';
        const bg = isTerminal ? '#0284c7' : isGaragem ? '#0f172a' : '#16a34a';
        const border = isTerminal ? '#0369a1' : isGaragem ? '#334155' : '#15803d';
        const iconSvg = isTerminal
          ? '<svg viewBox="0 0 24 24" width="14" height="14" fill="#fff"><path d="M4 16c0 .88.39 1.67 1 2.22V20c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h8v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1.78c.61-.55 1-1.34 1-2.22V6c0-3.5-3.58-4-8-4s-8 .5-8 4v10zm3.5 1c-.83 0-1.5-.67-1.5-1.5S6.67 14 7.5 14s1.5.67 1.5 1.5S8.33 17 7.5 17zm9 0c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5zm1.5-6H6V6h12v5z"/></svg>'
          : isGaragem
            ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="#fff"><path d="M19 9.3V4h-3v2.6L12 3 2 12h3v8h5v-6h4v6h5v-8h3l-3-2.7z"/></svg>'
            : '<svg viewBox="0 0 24 24" width="13" height="13" fill="#fff"><circle cx="12" cy="12" r="6"/></svg>';

        const customIcon = window.L.divIcon({
          className: 'stop-pin-icon',
          html: `<div style="background:${bg};border:2px solid ${border};width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.35);cursor:pointer;" title="${s.name}">${iconSvg}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });

        const stopMarker = window.L.marker([s.lat, s.lng], { icon: customIcon }).addTo(map);
        stopMarker.bindPopup(`
          <div style="font-family:sans-serif;font-size:12px;line-height:1.4;">
            <strong style="color:${bg};font-size:13px;">${s.name}</strong><br>
            <span style="color:#64748b;">${s.desc}</span><br>
            <small style="color:#94a3b8;">Coord: ${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}</small>
          </div>
        `);
        stopMarker._srtMeta = {
          lat: s.lat,
          lng: s.lng,
          isRegular: !isTerminal && !isGaragem,
          name: s.name || '',
          desc: s.desc || '',
          bg,
          isStopped: false,
          lastStopText: ''
        };
        stopLayers.push(stopMarker);
      });
    }
    updateStopColorsForVehicles(window.SRT_SIM.getVehicles());
  }

  function matchesFilter(v) {
    const alerts = window.SRT_SIM.evaluateVehicleAlerts(v);
    const cli = String(v.cliente || '').trim().toUpperCase();
    const lin = String(v.linha || '').trim().toUpperCase();

    if (currentFilter === 'line' && !v.inTrip) return false;
    if (currentFilter === 'ign_on' && !v.ignOn) return false;
    if (currentFilter === 'garage' && !v.inGarage) return false;
    if (currentFilter === 'alerts' && alerts.length === 0) return false;
    if (currentFilter === 'hsv' && cli !== 'HSV') return false;
    if (currentFilter === 'mun' && cli !== 'MUN' && cli !== 'TERM') return false;
    if (currentFilter === 'minebea' && cli !== 'MIN' && !cli.includes('MINEBEA') && !lin.includes('MINEBEA')) return false;
    if (currentFilter === 'oi' && cli !== 'OI' && !lin.includes('OI')) return false;

    if (selectedClients.size > 0) {
      const matchClient = Array.from(selectedClients).some((c) => {
        if (c === 'MIN') return cli === 'MIN' || cli.includes('MINEBEA') || lin.includes('MINEBEA');
        return cli === c || cli.includes(c) || (c.length >= 2 && lin.includes(c));
      });
      if (!matchClient) return false;
    }

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const hay = `${v.prefix} ${v.idveic} ${v.cliente} ${v.linha || ''} ${v.imei} ${v.iccid} ${v.tipo} ${v.pontos}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function updateStopColorsForVehicles(vehicles) {
    if (!map || usingFallback || !Array.isArray(stopLayers) || stopLayers.length === 0) return;
    const list = Array.isArray(vehicles) ? vehicles : [];
    const regularSvg = '<svg viewBox="0 0 24 24" width="13" height="13" fill="#fff"><circle cx="12" cy="12" r="6"/></svg>';
    stopLayers.forEach((m) => {
      const meta = m && m._srtMeta;
      if (!meta || !meta.isRegular) return;
      const stoppedVeh = list.find((v) => {
        if (!v || !Number.isFinite(Number(v.lat)) || !Number.isFinite(Number(v.lng))) return false;
        const spd = Number(v.speed ?? v.velocidade ?? 99);
        if (spd > 2) return false;
        return map.distance([meta.lat, meta.lng], [Number(v.lat), Number(v.lng)]) <= 60;
      });
      const stopped = Boolean(stoppedVeh);
      if (stopped && (!meta.isStopped || !meta.lastStopText)) {
        const hhmm = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const carLabel = stoppedVeh.prefix || stoppedVeh.carro || stoppedVeh.id || '?';
        meta.lastStopText = `Última parada: Carro ${carLabel} às ${hhmm}`;
        m.setPopupContent(`
          <div style="font-family:sans-serif;font-size:12px;line-height:1.4;">
            <strong style="color:${meta.bg};font-size:13px;">${meta.name}</strong><br>
            <span style="color:#64748b;">${meta.desc}</span><br>
            <small style="color:#94a3b8;">Coord: ${meta.lat.toFixed(5)}, ${meta.lng.toFixed(5)}</small><br>
            <strong style="color:#d97706;">${meta.lastStopText}</strong>
          </div>
        `);
        if (!meta.isStopped) {
          fetch('/api/stop-events', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ stop_name: meta.name, carro: String(carLabel), lat: meta.lat, lng: meta.lng })
          }).catch(() => {});
        }
      }
      if (stopped !== meta.isStopped) {
        meta.isStopped = stopped;
        const bg = stopped ? '#f59e0b' : '#16a34a';
        const border = stopped ? '#b45309' : '#15803d';
        m.setIcon(window.L.divIcon({
          className: 'stop-pin-icon',
          html: `<div style="background:${bg};border:2px solid ${border};width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,0.35);cursor:pointer;" title="${meta.name}">${regularSvg}</div>`,
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        }));
      }
    });
  }

  function updateVehicles(onSelectVehicle) {
    if (replayModeActive) {
      // Durante o modo Replay, a frota de tempo real é isolada para visualização limpa da rota
      return;
    }
    const vehicles = window.SRT_SIM.getVehicles();
    const activeIds = new Set(vehicles.map((v) => v.id));
    Object.keys(markers).forEach((id) => {
      if (!activeIds.has(id)) {
        if (map && markers[id] && map.hasLayer(markers[id])) map.removeLayer(markers[id]);
        delete markers[id];
      }
    });
    if (usingFallback) {
      const container = document.getElementById('srt-map-canvas');
      if (container) renderCanvasFallback(container, onSelectVehicle);
      return;
    }
    if (!map) return;

    // Detecção e dispersão organizada de veículos parados no mesmo ponto (ex: Garagem SRT)
    const posGroups = {};
    vehicles.forEach((v) => {
      if (!matchesFilter(v)) return;
      const key = `${v.lat.toFixed(4)}_${v.lng.toFixed(4)}`;
      if (!posGroups[key]) posGroups[key] = [];
      posGroups[key].push(v);
    });

    vehicles.forEach((v) => {
      const visible = matchesFilter(v);
      const isSelected = v.id === selectedVehicleId;

      if (!visible) {
        if (markers[v.id]) {
          map.removeLayer(markers[v.id]);
          delete markers[v.id];
        }
        return;
      }

      // Dispersa suavemente se houver múltiplos veículos na mesma coordenada (ex: na garagem)
      let displayLat = v.lat;
      let displayLng = v.lng;
      const key = `${v.lat.toFixed(4)}_${v.lng.toFixed(4)}`;
      const group = posGroups[key] || [];
      if (group.length > 1 && (!v.speed || v.speed < 4)) {
        const idx = group.findIndex((item) => item.id === v.id);
        const angle = (idx / group.length) * 2 * Math.PI;
        const radius = 0.00024; // ~24 metros de raio para não sobrepor ícones
        displayLat = v.lat + Math.sin(angle) * radius;
        displayLng = v.lng + Math.cos(angle) * radius;
      }

      if (!markers[v.id]) {
        const m = window.L.marker([displayLat, displayLng], {
          icon: createBusIcon(v, isSelected),
          zIndexOffset: isSelected ? 1000 : 0
        }).addTo(map);

        m.on('click', () => {
          selectedVehicleId = v.id;
          updateVehicles(onSelectVehicle);
          if (typeof onSelectVehicle === 'function') onSelectVehicle(v);
        });
        markers[v.id] = m;
      } else {
        markers[v.id].setLatLng([displayLat, displayLng]);
        markers[v.id].setIcon(createBusIcon(v, isSelected));
        markers[v.id].setZIndexOffset(isSelected ? 1000 : 0);
      }
    });

    if (trailPolyline) {
      map.removeLayer(trailPolyline);
      trailPolyline = null;
    }
    if (selectedVehicleId) {
      const sel = vehicles.find((v) => v.id === selectedVehicleId);
      if (sel && sel.history.length > 1) {
        trailPolyline = window.L.polyline(sel.history, {
          color: '#0284c7',
          weight: 4,
          opacity: 0.85,
          dashArray: '6, 6'
        }).addTo(map);
      }
    }
  }

  function focusVehicle(v, onSelectVehicle) {
    selectedVehicleId = v.id;
    if (map && !usingFallback) {
      map.setView([v.lat, v.lng], Math.max(map.getZoom(), 15), { animate: true });
    }
    updateVehicles(onSelectVehicle);
  }

  function recenter() {
    const center = getMapCenter();
    if (map && !usingFallback) {
      map.setView([center.lat, center.lng], center.zoom, { animate: true });
    }
  }

  function fitAll() {
    const vehicles = window.SRT_SIM.getVehicles().filter(matchesFilter);
    if (map && !usingFallback && vehicles.length) {
      const bounds = window.L.latLngBounds(vehicles.map((v) => [v.lat, v.lng]));
      map.fitBounds(bounds, { padding: [45, 45], maxZoom: 15, animate: true });
    }
  }

  function setFilter(filterVal, onSelectVehicle) {
    currentFilter = filterVal;
    updateVehicles(onSelectVehicle);
  }

  function setSelectedClients(clients, onSelectVehicle) {
    selectedClients = new Set((clients || []).map((c) => String(c).trim().toUpperCase()).filter(Boolean));
    updateVehicles(onSelectVehicle);
  }

  function setSearch(q, onSelectVehicle) {
    searchQuery = q || '';
    updateVehicles(onSelectVehicle);
  }

  function toggleRoutes(val) {
    showRoutes = val;
    drawOverlays();
  }

  function toggleStops(val) {
    showStops = val;
    drawOverlays();
  }

  function areRoutesVisible() {
    return !!(showRoutes || showStops);
  }

  function toggleGeofences(val) {
    showGeofences = val;
    drawOverlays();
  }

  function invalidate() {
    if (map && !usingFallback) {
      setTimeout(() => map.invalidateSize(), 60);
      setTimeout(() => map.invalidateSize(), 240);
    }
  }

  function renderCanvasFallback(container, onSelectVehicle) {
    const vehicles = window.SRT_SIM.getVehicles().filter(matchesFilter);
    const lats = vehicles.map((v) => v.lat);
    const lngs = vehicles.map((v) => v.lng);
    const minLat = (lats.length ? Math.min(...lats) : -23.55) - 0.03;
    const maxLat = (lats.length ? Math.max(...lats) : -23.19) + 0.03;
    const minLng = (lngs.length ? Math.min(...lngs) : -46.88) - 0.04;
    const maxLng = (lngs.length ? Math.max(...lngs) : -46.35) + 0.04;

    const toXY = (lat, lng) => ({
      x: ((lng - minLng) / (maxLng - minLng)) * 100,
      y: (1 - (lat - minLat) / (maxLat - minLat)) * 100
    });

    const routeSvg = showRoutes
      ? window.SRT_SIM.ROUTES.map((r) => {
          const pts = r.waypoints
            .map((w) => {
              const p = toXY(w[0], w[1]);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(' ');
          return `<polyline points="${pts}" fill="none" stroke="${r.color}" stroke-width="0.5" stroke-opacity="0.65"/>`;
        }).join('')
      : '';

    const markersHtml = vehicles
      .map((v) => {
        const p = toXY(v.lat, v.lng);
        const color = getVehicleColor(v);
        return `<button data-vid="${v.id}" class="fallback-pin" style="left:${p.x}%;top:${p.y}%;background:${color};" title="Carro ${v.prefix} (${v.cliente || 'Garagem/Disp.'})">${v.prefix}</button>`;
      })
      .join('');

    container.innerHTML = `
      <div class="fallback-map-wrap">
        <div class="fallback-badge">Modo Radar Vetorial (${vehicles.length} veículos · Guarulhos ↔ Jundiaí)</div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" class="fallback-svg">${routeSvg}</svg>
        ${markersHtml}
      </div>
    `;

    container.querySelectorAll('.fallback-pin').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = window.SRT_SIM.getVehicles().find((item) => item.id === btn.dataset.vid);
        if (v && onSelectVehicle) {
          selectedVehicleId = v.id;
          onSelectVehicle(v);
        }
      });
    });
  }

  let replayMarker = null;
  let replayPolyline = null;
  let replayFullTrackPolyline = null;

  function createReplayDivIcon(label) {
    const raw = String(label || 'Replay');
    const prefixMatch = raw.match(/(\d{2,4})/);
    const prefix = prefixMatch ? prefixMatch[1] : raw;
    const speedMatch = raw.match(/\(([^)]+)\)/);
    const speedTxt = speedMatch ? speedMatch[1] : '';
    return window.L.divIcon({
      className: 'replay-bus-icon',
      html: `<div style="display:flex;flex-direction:column;align-items:center;pointer-events:none;">
              <div style="width:26px;height:44px;background:#0284c7;border:2.5px solid #ffffff;border-radius:7px;box-shadow:0 4px 12px rgba(0,0,0,0.55);display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:3px 2px;position:relative;">
                <div style="width:18px;height:6px;background:#e0f2fe;border-radius:3px 3px 1px 1px;"></div>
                <span style="color:#ffffff;font-size:10px;font-weight:900;font-family:'JetBrains Mono',monospace;line-height:1;">${prefix}</span>
                <div style="width:16px;height:3px;background:#bae6fd;border-radius:1px;"></div>
              </div>
              ${speedTxt ? `<div style="margin-top:2px;background:#0f172a;color:#38bdf8;border:1px solid #38bdf8;border-radius:8px;padding:1px 6px;font-size:10px;font-weight:800;font-family:'JetBrains Mono',monospace;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.45);">${speedTxt}</div>` : ''}
             </div>`,
      iconSize: [48, 62],
      iconAnchor: [24, 24]
    });
  }

  function showReplayTrack(trackCoords, currentPoint, label, shouldFit) {
    if (!map || usingFallback) return;

    // Traçado completo da rota (já fica pronto e visível por inteiro no mapa)
    if (!replayFullTrackPolyline) {
      replayFullTrackPolyline = window.L.polyline(trackCoords, {
        color: '#0284c7',
        weight: 6,
        opacity: 0.45,
        dashArray: null
      }).addTo(map);
      if (shouldFit !== false) {
        try {
          map.fitBounds(replayFullTrackPolyline.getBounds(), { padding: [50, 50], maxZoom: 14 });
        } catch (e) {}
      }
    } else {
      replayFullTrackPolyline.setLatLngs(trackCoords);
      if (shouldFit) {
        try {
          map.fitBounds(replayFullTrackPolyline.getBounds(), { padding: [50, 50], maxZoom: 14 });
        } catch (e) {}
      }
    }

    // Traçado percorrido em destaque (linha tracejada âmbar vibrante)
    const traversedCoords = trackCoords.slice(0, Math.max(1, trackCoords.findIndex(pt => pt[0] === currentPoint[0] && pt[1] === currentPoint[1]) + 1));
    if (!replayPolyline) {
      replayPolyline = window.L.polyline(traversedCoords.length ? traversedCoords : [currentPoint], {
        color: '#f59e0b',
        weight: 6,
        opacity: 0.95
      }).addTo(map);
    } else {
      replayPolyline.setLatLngs(traversedCoords.length ? traversedCoords : [currentPoint]);
    }

    // Atualiza marcador SEMPRE com o novo ícone contendo o texto correto (sem depender de DOM ID)
    if (!replayMarker) {
      replayMarker = window.L.marker(currentPoint, { icon: createReplayDivIcon(label), zIndexOffset: 2000 }).addTo(map);
    } else {
      replayMarker.setLatLng(currentPoint);
      replayMarker.setIcon(createReplayDivIcon(label));
    }
  }

  function normalizeRouteKey(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/\b[123][º°O]?\s*T\b/g, '')
      .replace(/\bGLP\b/g, '')
      .replace(/[^A-Z0-9]+/g, ' ')
      .trim();
  }

  function setReplayMode(active, _vehId, replayLinha) {
    replayModeActive = Boolean(active);
    if (!map || usingFallback) return;
    if (replayModeActive) {
      // Oculta marcadores de tempo real para isolar o replay e não poluir o mapa
      Object.keys(markers).forEach((id) => {
        if (markers[id] && map.hasLayer(markers[id])) {
          map.removeLayer(markers[id]);
        }
      });
      if (trailPolyline && map.hasLayer(trailPolyline)) {
        map.removeLayer(trailPolyline);
        trailPolyline = null;
      }
      // Oculta pontos de parada para limpar o mapa no replay
      stopLayers.forEach((l) => {
        if (l && map.hasLayer(l)) map.removeLayer(l);
      });
      // Mantém apenas a rota KML da linha que o veículo fez (ou oculta todas se não houver correspondência)
      const targetKey = normalizeRouteKey(replayLinha);
      routeLayers.forEach((l) => {
        if (!l) return;
        const routeKey = normalizeRouteKey(l._srtRouteName);
        const matches = targetKey && routeKey && (routeKey.includes(targetKey) || targetKey.includes(routeKey));
        if (matches) {
          if (!map.hasLayer(l)) l.addTo(map);
        } else if (map.hasLayer(l)) {
          map.removeLayer(l);
        }
      });
    } else {
      // Restaura todos os marcadores ao vivo e overlays
      Object.keys(markers).forEach((id) => {
        if (markers[id] && !map.hasLayer(markers[id])) {
          markers[id].addTo(map);
        }
      });
      drawOverlays();
    }
  }

  function clearReplayTrack() {
    setReplayMode(false);
    if (replayFullTrackPolyline && map) {
      map.removeLayer(replayFullTrackPolyline);
      replayFullTrackPolyline = null;
    }
    if (replayPolyline && map) {
      map.removeLayer(replayPolyline);
      replayPolyline = null;
    }
    if (replayMarker && map) {
      map.removeLayer(replayMarker);
      replayMarker = null;
    }
  }

  function refreshOverlays() {
    drawOverlays();
  }

  return {
    init,
    updateVehicles,
    focusVehicle,
    recenter,
    fitAll,
    setFilter,
    setSelectedClients,
    getSelectedClients: () => Array.from(selectedClients),
    setSearch,
    setTileStyle,
    toggleRoutes,
    toggleStops,
    areRoutesVisible,
    toggleGeofences,
    refreshOverlays,
    setReplayMode,
    showReplayTrack,
    clearReplayTrack,
    setTomTomKey,
    invalidate,
    getSelectedId: () => selectedVehicleId
  };
})();
