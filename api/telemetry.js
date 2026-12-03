/**
 * Vercel Serverless Function — Telemetria e Histórico GPS no Neon (PostgreSQL)
 * Suporta consulta flexível de histórico para Replay por:
 *  - carro (obrigatório)
 *  - startDate, endDate (ou date)
 *  - startTime, endTime (ou padrão 00:00:00 a 23:59:59)
 */
const DEFAULT_NEON_URL =
  'postgresql://neondb_owner:npg_GkmxUb3EDR0O@ep-lively-thunder-b6w3ew0m-pooler.c-2.sa-east-1.aws.neon.tech/neondb?sslmode=require';

let neonClient = null;

function getSql() {
  if (neonClient) return neonClient;
  const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || DEFAULT_NEON_URL;
  if (!dbUrl) return null;
  const { neon } = require('@neondatabase/serverless');
  neonClient = neon(dbUrl);
  return neonClient;
}

function normalizeTime(t, defaultVal) {
  if (!t || typeof t !== 'string') return defaultVal;
  const clean = t.trim();
  if (/^\d{1,2}:\d{2}$/.test(clean)) return `${clean}:00`;
  if (/^\d{1,2}:\d{2}:\d{2}$/.test(clean)) return clean;
  return defaultVal;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const sql = getSql();
  if (!sql) {
    return res.status(200).json({
      ok: false,
      hasDatabase: false,
      message: 'DATABASE_URL não configurada na Vercel. Operando em modo cache local.'
    });
  }

  if (req.method === 'GET') {
    const { carro, idveic, date, startDate, endDate, startTime, endTime } = req.query;
    if (!carro && !idveic) {
      return res.status(400).json({ ok: false, error: 'Parâmetro carro obrigatório' });
    }

    const today = new Date().toISOString().slice(0, 10);
    const startD = (startDate || date || today).trim();
    const endD = (endDate || date || startD || today).trim();
    const startT = normalizeTime(startTime, '00:00:00');
    const endT = normalizeTime(endTime, '23:59:59');

    const fromMs = new Date(`${startD}T${startT}-03:00`).getTime();
    const toMs = new Date(`${endD}T${endT}-03:00`).getTime();

    try {
      const https = require('https');
      let sid = String(process.env.AUTTRAN_SID || '').trim();
      if (!sid && sql) {
        const sRows = await sql`SELECT config_value FROM system_config WHERE config_key = 'auttran_sid' LIMIT 1`.catch(() => []);
        if (sRows?.[0]?.config_value) sid = sRows[0].config_value.trim();
      }
      sid = sid || 'cc831f8228aa613dbba8eddfca774d62';

      const postAuttran = (pathStr, paramsObj) => new Promise((resolve, reject) => {
        const payload = new URLSearchParams(paramsObj).toString();
        const rHttps = https.request(
          {
            hostname: 'santaritaturismo.auttran.com',
            port: 443,
            path: pathStr,
            method: 'POST',
            rejectUnauthorized: false,
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
              'Content-Length': Buffer.byteLength(payload),
              'Cookie': `ICSSANTARITATURISMO=${sid}`
            }
          },
          (resp) => {
            let raw = '';
            resp.on('data', (c) => { raw += c; });
            resp.on('end', () => {
              try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
            });
          }
        );
        rHttps.setTimeout(15000, () => rHttps.destroy(new Error('Timeout Auttran Replay')));
        rHttps.on('error', reject);
        rHttps.write(payload);
        rHttps.end();
      });

      let targetIdveic = String(idveic || '').trim();
      if (!targetIdveic) {
        const live = await postAuttran(`/cdfmodules/statcarmoto.php?f=read&_dc=${Date.now()}`, {
          op: 'statcarmotomypost',
          sid,
          city: 'SANTARITATURISMO',
          userid: '8',
          username: 'David.santos',
          page: '1',
          start: '0',
          limit: '100'
        }).catch(() => null);
        const match = (live?.data || []).find((x) => String(x.frota || '').trim() === String(carro).trim());
        if (match?.idveic) targetIdveic = String(match.idveic);
      }

      if (!targetIdveic) {
        return res.status(200).json({ ok: true, carro, count: 0, points: [] });
      }

      const allRaw = [];
      let cursorFrom = fromMs;
      for (let page = 0; page < 6 && cursorFrom < toMs; page++) {
        const replay = await postAuttran('/cdfmodules/mapabox.php?f=nlpback', {
          op: 'mapaboxnlpback',
          sid,
          city: 'SANTARITATURISMO',
          userid: '8',
          username: 'David.santos',
          carros: targetIdveic,
          fromdate: String(cursorFrom),
          todate: String(toMs),
          reverse: '0'
        });
        const chunk = Array.isArray(replay?.data) ? replay.data : [];
        if (chunk.length === 0) break;
        allRaw.push(...chunk);
        if (chunk.length < 500) break;
        const lastUnix = Number(chunk[chunk.length - 1]?.unix || 0);
        if (!lastUnix || lastUnix <= cursorFrom) break;
        cursorFrom = lastUnix + 1000;
      }

      const points = allRaw.map((p) => {
        const dt = String(p.dia || '');
        const [dPart = startD, tPart = '00:00:00'] = dt.split(' ');
        const [yy, mm, dd] = dPart.split('-');
        const speed = Number(p.velocidade || 0);
        return {
          lat: Number(p.lat),
          lng: Number(p.lng),
          speed,
          ignicao: speed > 0 ? 1 : 0,
          odometro: Math.round(Number(p.odometro || 0) / 1000),
          time: tPart,
          datetime: dt,
          date_formatted: yy && mm && dd ? `${dd}/${mm}/${yy}` : dPart
        };
      });

      return res.status(200).json({
        ok: true,
        source: 'auttran_replay',
        carro,
        startDate: startD,
        endDate: endD,
        startTime: startT,
        endTime: endT,
        count: points.length,
        points
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
    const points = Array.isArray(body?.points) ? body.points : body ? [body] : [];
    if (!points.length) {
      return res.status(400).json({ ok: false, error: 'Nenhum ponto enviado' });
    }

    try {
      const today = new Date().toISOString().slice(0, 10);
      for (const p of points) {
        if (!p.carro || !p.lat || !p.lng) continue;
        await sql`
          INSERT INTO telemetry_history (carro, lat, lng, speed, ignicao, odometro, date_iso)
          VALUES (
            ${String(p.carro)}, 
            ${Number(p.lat)}, 
            ${Number(p.lng)}, 
            ${Number(p.speed || 0)}, 
            ${Number(p.ignicao || 0)}, 
            ${Number(p.odometro || 0)}, 
            ${p.date_iso || today}
          )
        `;
      }
      return res.status(200).json({ ok: true, inserted: points.length });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  return res.status(405).json({ ok: false, error: 'Método não permitido' });
};
