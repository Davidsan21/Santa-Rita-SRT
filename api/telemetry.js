/**
 * Vercel Serverless Function — Telemetria e Histórico GPS no Neon (PostgreSQL)
 * Suporta consulta de histórico para Replay e gravação de pontos.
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

module.exports = async function handler(req, res) {
  // CORS para permitir acesso de qualquer navegador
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
    const { carro, date } = req.query;
    if (!carro) {
      return res.status(400).json({ ok: false, error: 'Parâmetro carro obrigatório' });
    }
    const targetDate = date || new Date().toISOString().slice(0, 10);
    try {
      const rows = await sql`
        SELECT 
          lat, 
          lng, 
          speed, 
          ignicao, 
          odometro, 
          TO_CHAR(recorded_at AT TIME ZONE 'America/Sao_Paulo', 'HH24:MI:SS') as time
        FROM telemetry_history
        WHERE carro = ${String(carro)} AND date_iso = ${targetDate}
        ORDER BY recorded_at ASC
        LIMIT 2000
      `;
      return res.status(200).json({
        ok: true,
        carro,
        date: targetDate,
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

