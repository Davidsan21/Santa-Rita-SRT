/**
 * Frota Real & Telemetria AVL — Santa Rita Turismo (SANTARITATURISMO)
 * Dados importados do relatório "Status dos aparelhos" (Auttran / Cittati - 11/11/2026 18:23)
 */
window.SRT_SIM = (function () {
  const GEOFENCES = window.SRT_KML_DATA?.terminals || [
    { id: 'GAR-SRT', name: 'Garagem SRT Matriz (Guarulhos)', type: 'garagem', lat: -23.487783, lng: -46.5010196, radius: 260 },
    { id: 'POLO-MUN', name: 'Operação MUN (Guarulhos / Bonsucesso)', type: 'terminal', lat: -23.4418, lng: -46.4481, radius: 900 },
    { id: 'POLO-TERM', name: 'Terminal / Ponto Outro(s) - Termaco', type: 'terminal', lat: -23.4296, lng: -46.3745, radius: 450 },
    { id: 'POLO-HSV', name: 'Hospital São Vicente (Praça Dom Pedro II - Jundiaí)', type: 'terminal', lat: -23.183288, lng: -46.889254, radius: 350 }
  ];

  const DAILY_HISTORY_KEY = 'srt_daily_telemetry_history_v1';
  let dailyHistory = {}; // { 'YYYY-MM-DD': { 'carroPrefix': [ { lat, lng, speed, time, ignicao, odometro } ] } }

  try {
    const savedDaily = localStorage.getItem(DAILY_HISTORY_KEY);
    if (savedDaily) dailyHistory = JSON.parse(savedDaily);
  } catch (e) {}

  function getTodayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  function getYesterdayIso() {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString().slice(0, 10);
  }

  function saveDailyHistory() {
    try {
      // Manter últimos 7 dias gravados para não estourar armazenamento
      const keys = Object.keys(dailyHistory).sort();
      if (keys.length > 7) {
        keys.slice(0, keys.length - 7).forEach(k => delete dailyHistory[k]);
      }
      localStorage.setItem(DAILY_HISTORY_KEY, JSON.stringify(dailyHistory));
    } catch (e) {}
  }

  function recordDailyPoint(carro, point) {
    if (!carro) return;
    const today = getTodayIso();
    if (!dailyHistory[today]) dailyHistory[today] = {};
    if (!dailyHistory[today][carro]) dailyHistory[today][carro] = [];
    
    const arr = dailyHistory[today][carro];
    const last = arr[arr.length - 1];
    
    // Evitar gravar ponto repetido se o carro estiver parado
    if (!last || Math.abs(last.lat - point.lat) > 0.00008 || Math.abs(last.lng - point.lng) > 0.00008) {
      arr.push(point);
      if (arr.length > 300) arr.shift();
      saveDailyHistory();
    }
  }

  function getVehicleHistoryByDate(carro, dateIso) {
    const targetDate = dateIso || getTodayIso();
    if (dailyHistory[targetDate] && dailyHistory[targetDate][carro] && dailyHistory[targetDate][carro].length > 1) {
      return dailyHistory[targetDate][carro];
    }
    return null;
  }

  let customRoutes = null;
  let customStops = null;

  try {
    const savedRoutes = localStorage.getItem('srt_custom_kml_routes_v1');
    if (savedRoutes) customRoutes = JSON.parse(savedRoutes);
    const savedStops = localStorage.getItem('srt_custom_kml_stops_v1');
    if (savedStops) customStops = JSON.parse(savedStops);
  } catch (e) {}

  function setCustomKmlData(newRoutes, newStops) {
    if (Array.isArray(newRoutes)) {
      customRoutes = newRoutes;
      try { localStorage.setItem('srt_custom_kml_routes_v1', JSON.stringify(newRoutes)); } catch (e) {}
    }
    if (Array.isArray(newStops)) {
      customStops = newStops;
      try { localStorage.setItem('srt_custom_kml_stops_v1', JSON.stringify(newStops)); } catch (e) {}
    }
    pushLog('NOTICE', 'KML_IMPORT', `${customRoutes ? customRoutes.length : 0} rotas e ${customStops ? customStops.length : 0} paradas importadas no sistema.`);
  }

  function resetCustomKmlData() {
    customRoutes = null;
    customStops = null;
    try {
      localStorage.removeItem('srt_custom_kml_routes_v1');
      localStorage.removeItem('srt_custom_kml_stops_v1');
    } catch (e) {}
    pushLog('NOTICE', 'KML_IMPORT', 'Rotas restauradas para a base padrão oficial.');
  }

  // Todos os 26 aparelhos/veículos atualizados com o snapshot oficial Auttran (16/11/2026 10:21)
  const RAW_VEHICLES = [
    { idveic: 49, carro: '201', avl: '00:00:01', pos: '00:00:31', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 31558, sats: 8, hdop: 1.2, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4879, lon: -46.5020, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 31, imei: '868183032372901', iccid: '89550532180072312106', modelo: 'EXEMPLO', chapa: '201', debug: 'Conf:0:FK=0' },
    { idveic: 40, carro: '203', avl: '00:00:18', pos: '00:00:48', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 492520, sats: 16, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4877, lon: -46.5019, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 31, imei: '866039048186390', iccid: '89550531120039902194', modelo: 'EXEMPLO', chapa: '203', debug: 'Conf:0:FK=0' },
    { idveic: 54, carro: '205', avl: '00:00:12', pos: '00:00:43', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 164748, sats: 19, hdop: 0.5, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.2006, lon: -46.7950, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 0, imei: '866039043642413', iccid: '89550537010018042472', modelo: 'EXEMPLO', chapa: '205', debug: 'Conf:0:FK=0' },
    { idveic: 57, carro: '207', avl: '00:00:11', pos: '00:00:42', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 166275, sats: 19, hdop: 0.5, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.5053, lon: -46.3541, pontos: '', operadora: 'Santa Rita', apelido: 'Ariovaldo Da Silva', cliente: '', tipo: '[sem viagem]', tempo: '71:16:10', passageiros: 0, capac: 0, imei: '864866055635915', iccid: '89550537010018042761', modelo: 'EXEMPLO', chapa: '207', debug: 'Conf:0:FK=0' },
    { idveic: 42, carro: '211', avl: '00:00:00', pos: '00:00:30', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 49885, sats: 18, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.3943, lon: -46.4196, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 31, imei: '867857034094487', iccid: '89550532190043398563', modelo: 'EXEMPLO', chapa: '211', debug: 'Conf:0:FK=0' },
    { idveic: 46, carro: '213', avl: '00:00:00', pos: '00:00:33', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 2, odometro: 328669, sats: 16, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4866, lon: -46.5043, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 31, imei: '866039048123088', iccid: '89550532150042764439', modelo: 'EXEMPLO', chapa: '213', debug: 'Conf:0:FK=0' },
    { idveic: 48, carro: '551', avl: '00:00:05', pos: '00:00:35', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 1, motor: 1, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 69703, sats: 16, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4542, lon: -46.4440, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 48, imei: '867857034080460', iccid: '89550532190043397599', modelo: 'EXEMPLO', chapa: '551', debug: 'Conf:0:FK=0' },
    { idveic: 53, carro: '555', avl: '00:00:01', pos: '00:00:31', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 1, motor: 1, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 450345, sats: 18, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4257, lon: -46.4134, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 48, imei: '867857034061775', iccid: '89550531190027108468', modelo: 'EXEMPLO', chapa: '555', debug: 'Conf:0:FK=0' },
    { idveic: 37, carro: '571', avl: '00:00:01', pos: '00:00:49', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 40000, sats: 17, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4396, lon: -46.4058, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 48, imei: '866039049757728', iccid: '89550534120042148568', modelo: 'EXEMPLO', chapa: '571', debug: 'Conf:0:FK=0' },
    { idveic: 47, carro: '573', avl: '00:00:21', pos: '00:00:52', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 2, odometro: 696057, sats: 19, hdop: 0.5, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4772, lon: -46.4189, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 46, imei: '866039047992269', iccid: '89550537160004144517', modelo: 'EXEMPLO', chapa: '573', debug: 'Conf:0:FK=0' },
    { idveic: 45, carro: '705', avl: '00:00:10', pos: '00:00:41', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 7986, sats: 16, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4876, lon: -46.5016, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 46, imei: '866039043601963', iccid: '89550534120043232064', modelo: 'EXEMPLO', chapa: '705', debug: 'Conf:0:FK=0' },
    { idveic: 41, carro: '707', avl: '00:00:01', pos: '00:00:31', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 106096, sats: 15, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4878, lon: -46.5020, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 46, imei: '866039048120720', iccid: '89550534120024372905', modelo: 'EXEMPLO', chapa: '707', debug: 'Conf:0:FK=0' },
    { idveic: 61, carro: '771', avl: '00:00:07', pos: '00:00:37', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 4358, sats: 17, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.3287, lon: -46.7286, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 0, imei: '868183032205960', iccid: '89550534110036381358', modelo: 'EXEMPLO', chapa: '771', debug: 'Conf:0:FK=0' },
    { idveic: 52, carro: '773', avl: '00:00:08', pos: '00:00:39', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 50415, sats: 13, hdop: 0.7, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4880, lon: -46.5021, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 46, imei: '866039048122031', iccid: '89550537150009660534', modelo: 'EXEMPLO', chapa: '773', debug: 'Conf:0:FK=0' },
    { idveic: 36, carro: '775', avl: '> 99H', pos: '259:18:02', leitor: 'N/R', cnx: 0, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 39342, sats: 12, hdop: 0.9, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4881, lon: -46.5021, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 46, imei: '864866055593783', iccid: '89550532120038252509', modelo: 'EXEMPLO', chapa: '775', debug: 'Conf:0:FK=0' },
    { idveic: 43, carro: '777', avl: '00:00:25', pos: '00:01:24', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 6597, sats: 18, hdop: 0.5, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.5392, lon: -46.4505, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 46, imei: '866039049760276', iccid: '89550534120043236503', modelo: 'EXEMPLO', chapa: '777', debug: 'Conf:0:FK=0' },
    { idveic: 59, carro: '779', avl: '00:00:03', pos: '00:00:34', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 255563, sats: 13, hdop: 0.7, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.2739, lon: -46.7197, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 0, imei: '867857034081872', iccid: '89550532180069474174', modelo: 'EXEMPLO', chapa: '779', debug: 'Conf:0:FK=0' },
    { idveic: 56, carro: '905', avl: '00:00:15', pos: '00:00:52', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 108238, sats: 16, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4932, lon: -46.5062, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 0, imei: '866039048102900', iccid: '89550532190043404379', modelo: 'EXEMPLO', chapa: '905', debug: 'Conf:0:FK=0' },
    { idveic: 55, carro: '907', avl: '00:00:07', pos: '00:00:40', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 20353, sats: 19, hdop: 0.5, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.2005, lon: -46.7951, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 0, imei: '866039049762595', iccid: '89550534150015761964', modelo: 'EXEMPLO', chapa: '907', debug: 'Conf:0:FK=0' },
    { idveic: 44, carro: '909', avl: '00:00:04', pos: '00:00:35', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 41425, sats: 16, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.3317, lon: -46.7100, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 31, imei: '866039043643064', iccid: '89550532180072310290', modelo: 'EXEMPLO', chapa: '909', debug: 'Conf:0:FK=0' },
    { idveic: 38, carro: '961', avl: '00:00:19', pos: '00:00:49', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 2, odometro: 5865, sats: 8, hdop: 1.5, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4877, lon: -46.5015, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 17, imei: '866039043645622', iccid: '89550532120037171346', modelo: 'EXEMPLO', chapa: '961', debug: 'Conf:0:FK=0' },
    { idveic: 50, carro: '963', avl: '00:00:08', pos: '00:00:39', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 197465, sats: 18, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.5087, lon: -46.5497, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 17, imei: '868298063656798', iccid: '89550534150013868803', modelo: 'EXEMPLO', chapa: '963', debug: 'Conf:0:FK=0' },
    { idveic: 39, carro: '965', avl: '00:00:12', pos: '00:00:44', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 8080, sats: 9, hdop: 1.0, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4878, lon: -46.5012, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 17, imei: '866039049762363', iccid: '89550532180061756008', modelo: 'EXEMPLO', chapa: '965', debug: 'Conf:0:FK=0' },
    { idveic: 58, carro: '967', avl: '00:00:10', pos: '00:00:40', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 4550, sats: 16, hdop: 0.6, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.4899, lon: -46.3556, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 0, imei: '866039049761084', iccid: '89550534150048429258', modelo: 'EXEMPLO', chapa: '967', debug: 'Conf:0:FK=0' },
    { idveic: 60, carro: '8670', avl: '00:00:01', pos: '00:00:51', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 28800, sats: 11, hdop: 0.7, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.3111, lon: -46.7580, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 0, imei: '868298063658356', iccid: '89550534110017881574', modelo: 'EXEMPLO', chapa: '8670', debug: 'Conf:0:FK=0' },
    { idveic: 62, carro: '9170', avl: '00:00:01', pos: '00:00:32', leitor: 'N/R', cnx: 1, gps: 1, ignicao: 0, motor: 0, limpador: 0, ip: '10.0.0.2', chip: 'CLARO', soq: 1, odometro: 299754, sats: 19, hdop: 0.5, bat: 0.0, fw: '5.0', hw: 'AUTNEW', upd: -1, lat: -23.3112, lon: -46.7581, pontos: '', operadora: 'Santa Rita', cliente: '', tipo: '[sem viagem]', tempo: '', passageiros: 0, capac: 0, imei: '867857034876875', iccid: '89550537010018042464', modelo: 'EXEMPLO', chapa: '9170', debug: 'Conf:0:FK=0' }
  ];

  function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function buildVehicles() {
    const allTrips = window.SRT_TRIPS_DATA || [];
    return RAW_VEHICLES.map((r) => {
      const distGarage = haversineMeters(r.lat, r.lon, -23.487783, -46.5010196);
      const inGarage = distGarage <= 300;
      const inTrip = r.tipo === 'linha';
      const suntechMask = (r.ignicao ? 1 : 0) | (r.cnx ? 8 : 0);
      const speed = r.motor === 1 ? (inTrip ? 48 + ((r.idveic * 5) % 28) : 24) : 0;

      const vehTrips = allTrips.filter((t) => String(t.carro) === String(r.carro));
      const activeTrip = vehTrips.find((t) => t.status === 'Iniciada') || vehTrips[0] || null;
      const driverName = r.apelido || (activeTrip ? activeTrip.motorista : (r.cliente ? `Operação ${r.cliente}` : 'Sem escala ativa'));
      const lineName = activeTrip ? `${activeTrip.linha} (${activeTrip.itinerario})` : (inTrip ? `Linha ${r.cliente} (${r.tempo})` : (inGarage ? 'Garagem SRT Matriz' : 'Sem viagem atribuída'));

      return {
        ...r,
        id: `SRT-${r.carro}`,
        prefix: r.carro,
        plate: `Chapa ${r.chapa}`,
        protocol: `${r.hw} FW ${r.fw}`,
        tcpPort: 3329,
        routeCode: r.cliente || (inGarage ? 'GARAGEM' : 'DISPONÍVEL'),
        routeName: lineName,
        linha: activeTrip ? activeTrip.linha : (r.linha || ''),
        itinerario: activeTrip ? activeTrip.itinerario : '',
        driver: driverName,
        activeTrip,
        trips: vehTrips,
        lat: r.lat,
        lng: r.lon,
        baseLat: r.lat,
        baseLon: r.lon,
        bearing: r.lat < -23.35 ? 315 : 135,
        speed,
        ignOn: r.ignicao === 1,
        suntechMask,
        inGarage,
        inTrip,
        unallocated: !inTrip && r.ignicao === 1,
        history: [[r.lat, r.lon]]
      };
    });
  }

  let vehicles = buildVehicles();
  let logs = [];
  let trips = buildTrips();
  let paused = true; // Inicia em Snapshot Real 18:23 (coordenadas exatas do PDF)
  let tickCount = 0;

  function buildTrips() {
    if (window.SRT_TRIPS_DATA && Array.isArray(window.SRT_TRIPS_DATA) && window.SRT_TRIPS_DATA.length > 0) {
      return window.SRT_TRIPS_DATA.map((t) => ({
        tripId: `TRIP-${t.id}`,
        id: t.id,
        vehiclePrefix: String(t.carro),
        carro: String(t.carro),
        status: t.status,
        origem: t.origem,
        destino: t.destino,
        hProgSaida: t.hProgSaida,
        hRealSaida: t.hRealSaida,
        resSaida: t.resSaida,
        hProgChegada: t.hProgChegada,
        hRealChegada: t.hRealChegada,
        resChegada: t.resChegada,
        cliente: t.cliente,
        motorista: t.motorista,
        linha: t.linha,
        itinerario: t.itinerario,
        km: t.km,
        tempo: t.tempo,
        justified: false,
        justificationReason: ''
      }));
    }
    return vehicles
      .filter((v) => v.inTrip)
      .map((v) => ({
        tripId: `ID-${v.idveic}`,
        vehiclePrefix: v.prefix,
        cliente: v.cliente,
        tempo: v.tempo,
        passageiros: v.passageiros,
        capac: v.capac,
        odometro: v.odometro,
        sats: v.sats,
        hdop: v.hdop,
        status: v.sats < 8 || v.hdop > 1.2 ? 'GPS Degradado' : 'Em Linha Normal',
        justified: false,
        justificationReason: ''
      }));
  }

  function pushLog(level, source, message) {
    const debugLevel = window.SRT_DATA.getNum('GPRSSERVER_DEBUG_LEVEL', 4);
    const levelWeight = { FATAL: 0, ERROR: 1, WARN: 2, NOTICE: 3, DEBUG: 4 };
    if ((levelWeight[level] ?? 4) > debugLevel) return;
    const ts = new Date().toTimeString().slice(0, 8);
    logs.unshift({ id: Date.now() + Math.random(), ts, level, source, message });
    if (logs.length > 100) logs.pop();
  }

  // Logs iniciais reais baseados nos 26 aparelhos importados
  pushLog('NOTICE', 'IMPORTADOR', '26 veículos reais carregados do relatório "Status dos aparelhos" (11/11/2026 18:23)');
  pushLog('ERROR', 'GPRS:3329', 'Carro 775 (idveic=36, IMEI 864866055593783): CNX=0, AVL > 99H, Pos 147:20:20');
  pushLog('WARN', 'GPRS:3329', 'Carro 967 (idveic=58): Atraso de comunicação AVL 00:04:38 / Pos 00:05:08');
  pushLog('WARN', 'GPS:AUTNEW', 'Carro 8670 (idveic=60, HSV): Baixa cobertura GPS (6 sats, HDOP 1,4)');
  pushLog('DEBUG', 'AUTNEW:5.0', 'Operação ativa: 6 linhas HSV (Jundiaí), 3 linhas MUN, 1 linha TERM (Ponto: Outro(s))');

  function evaluateVehicleAlerts(v) {
    const speedMax = window.SRT_DATA.getNum('VELOCIDADE_MAXIMA', 92);
    const alerts = [];
    if (v.cnx === 0) {
      alerts.push({ code: 'OFFLINE', severity: 'critical', label: `Sem Conexão (AVL ${v.avl})` });
    }
    if (v.avl !== '> 99H' && v.avl >= '00:03:00') {
      alerts.push({ code: 'ATRASO_AVL', severity: 'warning', label: `Delay AVL ${v.avl}` });
    }
    if (v.sats < 8 || v.hdop >= 1.2) {
      alerts.push({ code: 'GPS_FRACO', severity: 'warning', label: `GPS ${v.sats} sats / HDOP ${v.hdop}` });
    }
    if (v.speed > speedMax) {
      alerts.push({ code: 'VELOCIDADE', severity: 'critical', label: `Excesso ${v.speed} km/h (>${speedMax})` });
    }
    if (v.ignOn && !v.inTrip) {
      alerts.push({ code: 'SEM_VIAGEM', severity: 'info', label: 'Ignição ON [sem viagem]' });
    }
    return alerts;
  }

  function step() {
    if (paused) return;
    // Se estiver conectado em tempo real ao Auttran ou CCO ativo, NUNCA simula movimento fictício
    if (liveState.apiConnected || (liveState.auttran && liveState.auttran.enabled) || liveState.liveCount > 0) return;
    tickCount += 1;
    const speedMax = window.SRT_DATA.getNum('VELOCIDADE_MAXIMA', 92);

    vehicles.forEach((v, idx) => {
      if (v.cnx === 0 || !v.ignOn) {
        v.speed = 0;
        return;
      }
      // Pequeno deslocamento realista na região de atuação do veículo
      const prevLat = v.lat;
      const prevLng = v.lng;
      const angle = (tickCount * 0.25 + idx) % (Math.PI * 2);
      const stepDeg = v.inTrip ? 0.00045 : 0.00018;
      v.lat = Number((v.lat + Math.cos(angle) * stepDeg).toFixed(6));
      v.lng = Number((v.lng + Math.sin(angle) * stepDeg).toFixed(6));
      v.bearing = Math.round(((Math.atan2(Math.sin(angle), Math.cos(angle)) * 180) / Math.PI + 360) % 360);
      v.speed = Math.max(15, Math.min(speedMax - 4, Math.round(45 + Math.sin(tickCount + idx) * 20)));
      v.odometro += v.inTrip ? 1 : 0;
      v.history.push([v.lat, v.lng]);
      if (v.history.length > 20) v.history.shift();
      recordTrafficSegment(v, prevLat, prevLng, v.lat, v.lng, v.speed);
    });

    window.dispatchEvent(new CustomEvent('srt:sim-tick', { detail: { tickCount } }));
  }

  function decodeSuntechMask(mask) {
    return {
      ignicao: Boolean(mask & 1),
      portaDianteira: Boolean(mask & 2),
      portaTraseira: Boolean(mask & 4),
      comunicacaoAtiva: Boolean(mask & 8),
      raw: `(0,6,12) -> bits [${mask & 8 ? 1 : 0}${mask & 4 ? 1 : 0}${mask & 2 ? 1 : 0}${mask & 1 ? 1 : 0}]`
    };
  }

  function sendCommandToVehicle(vehicleId, messageText) {
    const v = vehicles.find((item) => item.id === vehicleId);
    if (!v) return false;
    const triggerId = window.SRT_DATA.get('GPRSSERVER_TRIGGER_ID_MENSAGENS');
    pushLog('NOTICE', `TRIGGER#${triggerId}`, `Comando enviado para Carro ${v.prefix} (IMEI ${v.imei}, IP ${v.ip}): "${messageText}"`);
    return true;
  }

  function triggerDaemon(triggerKey, label) {
    const id = window.SRT_DATA.get(triggerKey);
    pushLog('NOTICE', `TRIGGER#${id}`, `Disparo manual executado para ${label} (${triggerKey}=${id})`);
  }

  function justifyTrip(tripId, reason) {
    const t = trips.find((item) => item.tripId === tripId);
    if (!t) return false;
    t.justified = true;
    t.justificationReason = reason;
    pushLog('NOTICE', 'METAS_CDF', `Viagem ${tripId} (Carro ${t.vehiclePrefix}) justificada: ${reason}`);
    return true;
  }

  function resetToSnapshot() {
    vehicles = buildVehicles();
    trips = buildTrips();
    paused = true;
    pushLog('NOTICE', 'SNAPSHOT', 'Posições restauradas para o snapshot real do PDF (11/11/2026 18:23)');
    window.dispatchEvent(new CustomEvent('srt:sim-tick', { detail: { reset: true } }));
  }

  function getStats() {
    const limite = window.SRT_DATA.getNum('CARROSCONTRATADOS_LIMITE', 34);
    const tolerancia = window.SRT_DATA.getNum('CARROSCONTRATADOS_TOLERANCIA', 3);
    const totalFleet = vehicles.length;
    const online = vehicles.filter((v) => v.cnx === 1).length;
    const offline = vehicles.filter((v) => v.cnx === 0).length;
    const ignOn = vehicles.filter((v) => v.ignOn).length;
    const inTrip = vehicles.filter((v) => v.inTrip).length;
    const inGarage = vehicles.filter((v) => v.inGarage).length;
    const passengers = vehicles.reduce((acc, v) => acc + (v.passageiros || 0), 0);

    return {
      limite,
      tolerancia,
      maxTolerado: limite + tolerancia,
      activeCount: ignOn,
      totalFleet,
      online,
      offline,
      ignOn,
      inTrip,
      inGarage,
      passengers,
      speeding: vehicles.filter((v) => evaluateVehicleAlerts(v).some((a) => a.code === 'VELOCIDADE')).length,
      alertsCount: vehicles.filter((v) => evaluateVehicleAlerts(v).length > 0).length
    };
  }

  let liveState = {
    apiConnected: false,
    activePorts: [],
    liveCount: 0,
    lastSync: null,
    auttran: { enabled: false, hasSid: false, lastSync: '', lastError: '', lastTotal: 0 }
  };

  function calcBearingDeg(lat1, lng1, lat2, lng2) {
    const toRad = (d) => (d * Math.PI) / 180;
    const toDeg = (r) => (r * 180) / Math.PI;
    const y = Math.sin(toRad(lng2 - lng1)) * Math.cos(toRad(lat2));
    const x =
      Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
      Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lng2 - lng1));
    return Math.round((toDeg(Math.atan2(y, x)) + 360) % 360);
  }

  const TRAFFIC_STORAGE_KEY = 'srt_traffic_segments_v1';
  let trafficSegments = [];
  const streetCache = {};
  try {
    const savedSegs = localStorage.getItem(TRAFFIC_STORAGE_KEY);
    if (savedSegs) trafficSegments = JSON.parse(savedSegs).slice(-450);
  } catch (e) {}

  function saveTrafficSegments() {
    try {
      localStorage.setItem(TRAFFIC_STORAGE_KEY, JSON.stringify(trafficSegments.slice(-450)));
    } catch (e) {}
  }

  function snapSegmentToStreet(seg, lat1, lng1, lat2, lng2) {
    const dist = haversineMeters(lat1, lng1, lat2, lng2);
    if (dist < 40 || dist > 4500) return;
    const url = `https://router.project-osrm.org/route/v1/driving/${lng1},${lat1};${lng2},${lat2}?overview=full&geometries=geojson`;
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const coords = data?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length >= 2) {
          seg.coords = coords.map((c) => [c[1], c[0]]);
          seg.snapped = true;
          saveTrafficSegments();
          window.dispatchEvent(new CustomEvent('srt:sim-tick', { detail: { snapped: true } }));
        }
      })
      .catch(() => {});
  }

  function recordTrafficSegment(v, oldLat, oldLng, newLat, newLng, speedVal) {
    const dist = haversineMeters(oldLat, oldLng, newLat, newLng);
    if (dist < 25 || !v.ignOn) return;
    const seg = {
      id: `${v.prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      coords: [
        [oldLat, oldLng],
        [newLat, newLng]
      ],
      speed: Number(speedVal) || 0,
      carro: v.prefix,
      cliente: v.cliente || 'GAR',
      time: new Date().toTimeString().slice(0, 5),
      snapped: false
    };
    trafficSegments.push(seg);
    if (trafficSegments.length > 450) trafficSegments.shift();
    saveTrafficSegments();
    snapSegmentToStreet(seg, oldLat, oldLng, newLat, newLng);
  }

  function clearTrafficSegments() {
    trafficSegments = [];
    try { localStorage.removeItem(TRAFFIC_STORAGE_KEY); } catch (e) {}
    window.dispatchEvent(new CustomEvent('srt:sim-tick', { detail: { trafficCleared: true } }));
  }

  let lastGeocodeTime = 0;
  let geocodeBlockedUntil = 0;

  async function lookupStreetName(lat, lon, vehicleHint = null) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

    // 1. Proximidade de pontos conhecidos SRT (instantâneo e sem consumo de rede)
    const dGarage = Math.hypot(lat - (-23.4882), lon - (-46.5018));
    if (dGarage < 0.0035) return 'Garagem Central SRT — Av. Dr. Assis Ribeiro / Ayrton Senna';

    const dMinebea = Math.hypot(lat - (-23.4475), lon - (-46.5210));
    if (dMinebea < 0.004) return 'Complexo Industrial Minebea — Distrito Industrial';

    const dGlp = Math.hypot(lat - (-23.4350), lon - (-46.4850));
    if (dGlp < 0.004) return 'Parque Logístico GLP';

    if (vehicleHint && vehicleHint.pos && vehicleHint.pos.length > 3 && !vehicleHint.pos.match(/^\d{2}:\d{2}/)) {
      return vehicleHint.pos;
    }

    const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
    if (streetCache[key]) return streetCache[key];

    // Se Nominatim bloqueou recentemente (429), não dispara requisição para manter o console limpo
    const now = Date.now();
    if (now < geocodeBlockedUntil || (now - lastGeocodeTime) < 2000) {
      return `Região Metropolitana SP (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
    }

    lastGeocodeTime = now;
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=17`,
        { headers: { 'Accept-Language': 'pt-BR' } }
      );
      if (resp.status === 429) {
        geocodeBlockedUntil = Date.now() + 120000; // pausa 2 min
        return `Região Metropolitana SP (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
      }
      if (!resp.ok) return null;
      const data = await resp.json();
      const addr = data.address || {};
      const road = addr.road || addr.pedestrian || addr.suburb || data.display_name?.split(',')[0] || '';
      const area = addr.suburb || addr.city_district || addr.city || addr.town || '';
      const label = road ? (area ? `${road} — ${area}` : road) : area || null;
      if (label) streetCache[key] = label;
      return label;
    } catch (e) {
      return `Região Metropolitana SP (${lat.toFixed(4)}, ${lon.toFixed(4)})`;
    }
  }

  function applyLivePacket(pkt) {
    const v = vehicles.find((item) => item.imei === String(pkt.imei) || item.prefix === String(pkt.carro || ''));
    if (!v) return false;
    const prevLat = v.lat;
    const prevLng = v.lng;
    const newLat = Number(pkt.lat);
    const newLon = Number(pkt.lon);
    const nextSpeed = Number.isFinite(Number(pkt.speed)) ? Number(pkt.speed) : v.speed;
    const nextIgn = pkt.ignicao !== undefined ? Number(pkt.ignicao) === 1 : v.ignOn;

    if (Number.isFinite(newLat) && Number.isFinite(newLon)) {
      if (Math.abs(newLat - v.lat) > 0.00003 || Math.abs(newLon - v.lng) > 0.00003) {
        v.bearing = calcBearingDeg(v.lat, v.lng, newLat, newLon);
        v.history.push([newLat, newLon]);
        if (v.history.length > 35) v.history.shift();
        if (nextIgn) {
          recordTrafficSegment(v, prevLat, prevLng, newLat, newLon, nextSpeed);
        }
      }
      v.lat = newLat;
      v.lng = newLon;
      v.inGarage = haversineMeters(newLat, newLon, -23.487783, -46.5010196) <= 300;
    }

    v.speed = nextSpeed;
    v.ignicao = pkt.ignicao !== undefined ? Number(pkt.ignicao) : v.ignicao;
    v.ignOn = v.ignicao === 1;
    v.motor = pkt.motor !== undefined ? Number(pkt.motor) : v.ignicao;
    if (pkt.limpador !== undefined) v.limpador = Number(pkt.limpador);
    if (pkt.porta !== undefined) v.porta = Number(pkt.porta);
    v.sats = pkt.sats !== undefined ? Number(pkt.sats) : v.sats;
    v.hdop = pkt.hdop !== undefined ? Number(pkt.hdop) : v.hdop;
    if (pkt.odometro !== null && pkt.odometro !== undefined) v.odometro = Number(pkt.odometro);
    v.cnx = pkt.cnx !== undefined ? Number(pkt.cnx) : 1;
    v.gps = pkt.gps !== undefined ? Number(pkt.gps) : 1;
    if (pkt.soq !== undefined) v.soq = Number(pkt.soq);
    if (pkt.avl) v.avl = pkt.avl;
    if (pkt.pos) v.pos = pkt.pos;
    // Prioridade 0: Etiqueta/Cliente editado manualmente pelo operador (Neon DB vehicle_overrides)
    const manualOv = window.SRT_GET_VEHICLE_OVERRIDE ? window.SRT_GET_VEHICLE_OVERRIDE(v.prefix || v.carro) : null;
    // Prioridade 1: Escala do dia importada/ativa para este veículo (upload PDF/XLS/Neon)
    const dayTrips = (window.SRT_GET_ACTIVE_DAY_TRIPS ? window.SRT_GET_ACTIVE_DAY_TRIPS(v.prefix || v.carro) : null) || (v.scaleTrips || []);
    const activeTrip =
      (dayTrips || []).find((t) => t.status === 'Iniciada' || String(t.status).includes('Trânsito')) ||
      (dayTrips || []).find((t) => t.status !== 'Terminada' && !String(t.status).includes('Concluída') && t.status !== 'Cancelada') ||
      (dayTrips && dayTrips.length > 0 ? dayTrips[0] : null);

    if (manualOv && (manualOv.cliente || manualOv.linha || manualOv.motorista)) {
      v.cliente = manualOv.cliente === 'NONE' ? '' : String(manualOv.cliente || '').trim().toUpperCase();
      if (manualOv.linha) v.linha = manualOv.linha;
      if (manualOv.motorista) {
        v.driver = manualOv.motorista;
        v.motorista = manualOv.motorista;
      }
      v.manualOverride = true;
    } else if (activeTrip && activeTrip.cliente) {
      v.manualOverride = false;
      v.cliente = String(activeTrip.cliente).trim().toUpperCase();
      if (activeTrip.linha || activeTrip.itinerario) v.linha = activeTrip.itinerario || activeTrip.linha;
      if (activeTrip.motorista) v.driver = activeTrip.motorista;
      v.hasScale = true;
    } else if (pkt.cliente && String(pkt.cliente).trim() && pkt.cliente !== '[sem viagem]') {
      // Prioridade 2: Telemetria transmitida em tempo real pelo Auttran AVL (ex: HSV para 905)
      v.manualOverride = false;
      v.cliente = String(pkt.cliente).trim().toUpperCase();
      if (pkt.linha) v.linha = pkt.linha;
      if (pkt.driver) v.driver = pkt.driver;
    } else {
      v.manualOverride = false;
      if (pkt.cliente !== undefined) v.cliente = pkt.cliente;
      if (pkt.linha) v.linha = pkt.linha;
      if (pkt.driver) v.driver = pkt.driver;
    }
    if (pkt.tipo !== undefined && pkt.tipo && pkt.tipo !== '[sem viagem]') {
      v.tipo = pkt.tipo;
      v.inTrip = true;
    } else if (v.inTrip && v.cliente) {
      v.tipo = 'linha';
    } else if (pkt.tipo) {
      v.tipo = pkt.tipo;
      v.inTrip = false;
    }
    if (pkt.passageiros !== undefined) v.passageiros = Number(pkt.passageiros);
    if (pkt.capac !== undefined && Number(pkt.capac) > 0) v.capac = Number(pkt.capac);
    if (pkt.tstamp) v.tstamp = pkt.tstamp;

    v.liveSource = pkt.source || 'Tempo Real';
    v.receivedAt = pkt.receivedAt || new Date().toTimeString().slice(0, 8);
    v.suntechMask = (v.ignicao ? 1 : 0) | ((v.porta ? 1 : 0) << 1) | (v.cnx ? 8 : 0);

    // Gravar histórico diário persistente do veículo
    recordDailyPoint(v.prefix || v.carro, {
      lat: v.lat,
      lng: v.lng,
      speed: v.speed,
      time: v.receivedAt,
      ignicao: v.ignicao,
      odometro: v.odometro,
      linha: v.linha,
      cliente: v.cliente
    });

    return true;
  }

  const VERCEL_CFG_KEY = 'srt_auttran_web_cfg_v1';

  const DEFAULT_AUTTRAN_SID = 'b80d8b3595bf844d5eadfacdf66dd0f1';

  function loadWebAuttranCfg() {
    try {
      const raw = localStorage.getItem(VERCEL_CFG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.sid === 'e559dd610af9a1c3ffb32a450ba17dc3' || parsed.sid === 'df070c47dff36605b50986f28413d34e')) {
          parsed.sid = DEFAULT_AUTTRAN_SID;
          localStorage.setItem(VERCEL_CFG_KEY, JSON.stringify(parsed));
        }
        return parsed;
      }
    } catch (e) {}
    return {
      sid: DEFAULT_AUTTRAN_SID,
      username: 'David.santos',
      userid: '8',
      city: 'SANTARITATURISMO',
      enabled: true
    };
  }

  let backendMode = window.location.hostname.includes('vercel.app') ? 'vercel' : null;

  async function pollVercelAuttran() {
    const webCfg = loadWebAuttranCfg();
    if (webCfg && webCfg.enabled === false) {
      liveState.apiConnected = true;
      liveState.activePorts = ['HTTPS/Vercel'];
      window.dispatchEvent(new CustomEvent('srt:sim-tick', { detail: { live: false } }));
      return;
    }
    const payload = {
      sid: DEFAULT_AUTTRAN_SID,
      username: 'David.santos',
      userid: '8',
      city: 'SANTARITATURISMO',
      enabled: true,
      ...(webCfg || {})
    };
    try {
      const resp = await fetch('/api/auttran-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!resp.ok) return;
      const data = await resp.json();
      liveState.apiConnected = true;
      liveState.activePorts = ['HTTPS/Vercel'];
      liveState.auttran = {
        enabled: Boolean(data.ok),
        hasSid: true,
        lastSync: data.lastSync || '',
        lastError: data.lastError || '',
        lastTotal: data.lastTotal || 0
      };
      let changed = 0;
      if (data.ok && Array.isArray(data.updates)) {
        data.updates.forEach((u) => {
          if (applyLivePacket(u)) changed++;
        });
        liveState.liveCount = data.lastTotal || data.updates.length;
        paused = true;
      }
      window.dispatchEvent(new CustomEvent('srt:sim-tick', { detail: { live: Boolean(data.ok), changed } }));
    } catch (e) {}
  }

  async function pollLiveApi() {
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
    if (backendMode === 'vercel') {
      await pollVercelAuttran();
      return;
    }
    try {
      const resp = await fetch('/api/live', { cache: 'no-store' });
      if (resp.status === 404) {
        backendMode = 'vercel';
        await pollVercelAuttran();
        return;
      }
      if (!resp.ok) {
        liveState.apiConnected = false;
        return;
      }
      backendMode = 'local';
      const data = await resp.json();
      liveState.apiConnected = true;
      liveState.activePorts = data.activePorts || [];
      liveState.liveCount = data.liveCount || data.lastTotal || (Array.isArray(data.updates) ? data.updates.length : 0);
      paused = true;
      liveState.lastSync = data.serverTime;
      if (data.auttran) liveState.auttran = data.auttran;

      let changed = 0;
      (data.updates || []).forEach((u) => {
        if (applyLivePacket(u)) changed++;
      });
      if (Array.isArray(data.logs) && data.logs.length) {
        data.logs.slice(0, 5).forEach((l) => {
          if (!logs.some((ex) => ex.ts === l.ts && ex.message === l.message)) {
            logs.unshift({ id: Date.now() + Math.random(), ...l });
          }
        });
        if (logs.length > 100) logs.length = 100;
      }
      window.dispatchEvent(new CustomEvent('srt:sim-tick', { detail: { live: true, changed } }));
    } catch (e) {
      liveState.apiConnected = false;
    }
  }

  async function configureAuttran(cfg) {
    try {
      const prev = loadWebAuttranCfg() || {};
      localStorage.setItem(VERCEL_CFG_KEY, JSON.stringify({ ...prev, ...cfg }));
    } catch (e) {}

    try {
      const resp = await fetch('/api/auttran-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cfg)
      });
      if (resp.status !== 404) {
        const result = await resp.json();
        await pollLiveApi();
        return result;
      }
    } catch (e) {}

    // Fallback Vercel Serverless (/api/auttran-sync)
    if (cfg.enabled === false) {
      liveState.auttran = { ...liveState.auttran, enabled: false };
      window.dispatchEvent(new CustomEvent('srt:sim-tick', { detail: { live: false } }));
      return { ok: true, enabled: false };
    }
    const vResp = await fetch('/api/auttran-sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg)
    });
    const vRes = await vResp.json();
    await pollVercelAuttran();
    return vRes;
  }

  async function sendTelemetryPacket(pkt) {
    applyLivePacket({ ...pkt, receivedAt: new Date().toTimeString().slice(0, 8), source: 'HTTP/Teste Ao Vivo' });
    pushLog('NOTICE', 'TELEMETRY', `Atualização ao vivo IMEI ${pkt.imei}: (${pkt.lat}, ${pkt.lon}) vel=${pkt.speed} km/h`);
    if (window.location.protocol === 'http:' || window.location.protocol === 'https:') {
      try {
        await fetch('/api/telemetry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(pkt)
        });
      } catch (e) {}
    }
    window.dispatchEvent(new CustomEvent('srt:sim-tick', { detail: { live: true } }));
  }

  function syncFromAuttranText(rawText) {
    const lines = String(rawText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let updated = 0;

    lines.forEach((line) => {
      // Procura IMEI de 14-16 dígitos e coordenadas (-23.xxxx / -23,xxxx e -46.xxxx / -46,xxxx)
      const imeiMatch = line.match(/\b(\d{14,16})\b/);
      const coordMatch = line.match(/(-2[0-9][.,]\d{3,6})\s*[,\t;\s]+(-4[0-9][.,]\d{3,6})/);
      if (imeiMatch && coordMatch) {
        const imei = imeiMatch[1];
        const lat = Number(coordMatch[1].replace(',', '.'));
        const lon = Number(coordMatch[2].replace(',', '.'));
        if (applyLivePacket({ imei, lat, lon, cnx: 1, gps: 1, source: 'Sync Auttran' })) {
          updated++;
        }
      }
    });

    if (updated > 0) {
      pushLog('NOTICE', 'SYNC_AUTTRAN', `${updated} aparelhos sincronizados via texto/tabela do Auttran`);
      window.dispatchEvent(new CustomEvent('srt:sim-tick', { detail: { synced: updated } }));
    }
    return updated;
  }

  setInterval(step, 2000);
  setInterval(pollLiveApi, 5000);
  setTimeout(pollLiveApi, 400);

  return {
    GEOFENCES,
    get STOPS() { return customStops || window.SRT_KML_DATA?.stops || []; },
    get ROUTES() { return customRoutes || window.SRT_KML_DATA?.routes || []; },
    setCustomKmlData,
    resetCustomKmlData,
    getTodayIso,
    getYesterdayIso,
    getVehicleHistoryByDate,
    getVehicles: () => {
      try {
        const raw = sessionStorage.getItem('srt_auth_session') || localStorage.getItem('srt_auth_session');
        if (raw) {
          const u = JSON.parse(raw)?.user;
          if (u && u.role !== 'admin') {
            const ac = String(u.allowed_clients || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
            if (ac.length > 0) {
              return vehicles.filter((v) => ac.includes(String(v.cliente || '').toUpperCase()));
            }
          }
        }
      } catch (_) {}
      return vehicles;
    },
    getTrafficSegments: () => trafficSegments,
    clearTrafficSegments,
    lookupStreetName,
    getTrips: () => trips,
    getTodayTrips: () => (window.SRT_TRIPS_DATA || []),
    getLogs: () => logs,
    getStats,
    getLiveStatus: () => liveState,
    evaluateVehicleAlerts,
    decodeSuntechMask,
    sendCommandToVehicle,
    sendTelemetryPacket,
    syncFromAuttranText,
    configureAuttran,
    pollLiveApi,
    triggerDaemon,
    justifyTrip,
    resetToSnapshot,
    pushLog,
    isPaused: () => paused,
    setPaused: (val) => {
      paused = Boolean(val);
      pushLog('NOTICE', 'PAINEL', paused ? 'Modo Snapshot Real (18:23) ativo' : 'Simulação contínua AVL iniciada');
    }
  };
})();
