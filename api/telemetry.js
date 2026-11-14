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
    const { carro, date, startDate, endDate, startTime, endTime } = req.query;
    if (!carro) {
      return res.status(400).json({ ok: false, error: 'Parâmetro carro obrigatório' });
    }

    const today = new Date().toISOString().slice(0, 10);
    const startD = (startDate || date || today).trim();
    const endD = (endDate || date || startD || today).trim();
    const startT = normalizeTime(startTime, '00:00:00');
    const endT = normalizeTime(endTime, '23:59:59');

    const startTs = `${startD} ${startT} America/Sao_Paulo`;
    const endTs = `${endD} ${endT} America/Sao_Paulo`;

    try {
      const rows = await sql`
        SELECT 
          lat, 
          lng, 
          speed, 
          ignicao, 
          odometro, 
          TO_CHAR(recorded_at AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI:SS') as time,
          TO_CHAR(recorded_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS') as datetime,
          TO_CHAR(recorded_at AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') as date_formatted
        FROM telemetry_history
        WHERE carro = ${String(carro)}
          AND recorded_at >= ${startTs}::timestamptz
          AND recorded_at <= ${endTs}::timestamptz
        ORDER BY recorded_at ASC
        LIMIT 4000
      `;

      return res.status(200).json({
        ok: true,
        carro,
        startDate: startD,
        endDate: endD,
        startTime: startT,
        endTime: endT,
        count: rows.length,
        points: rows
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
