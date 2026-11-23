/**
 * Vercel Serverless Function — Controle de Limite de Velocidade dos Veículos (Neon PostgreSQL)
 * Endpoint: GET /api/speed-limits & POST /api/speed-limits
 */
const { neon } = require('@neondatabase/serverless');

const DEFAULT_NEON_URL =
  'postgresql://neondb_owner:npg_GkmxUb3EDR0O@ep-lively-thunder-b6w3ew0m-pooler.c-2.sa-east-1.aws.neon.tech/neondb?sslmode=require';

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || DEFAULT_NEON_URL;
  const sql = neon(dbUrl);

  try {
    if (req.method === 'GET') {
      const rows = await sql`
        SELECT carro, imei, capacidade, max_speed, rain_max_speed, updated_at
        FROM vehicle_speed_limits
        ORDER BY carro ASC
      `;
      return res.status(200).json({ ok: true, data: rows, count: rows.length });
    }

    if (req.method === 'POST') {
      let body = {};
      if (typeof req.body === 'string') {
        try { body = JSON.parse(req.body); } catch { body = {}; }
      } else if (req.body && typeof req.body === 'object') {
        body = req.body;
      }

      // Atualização em lote (todos os veículos da frota)
      if (body.bulk_max_speed !== undefined) {
        const speed = Math.max(20, Math.min(130, Number(body.bulk_max_speed) || 90));
        await sql`
          UPDATE vehicle_speed_limits
          SET max_speed = ${speed}, updated_at = NOW()
        `;
        const updated = await sql`SELECT carro, imei, max_speed FROM vehicle_speed_limits ORDER BY carro`;
        return res.status(200).json({
          ok: true,
          message: `Velocidade máxima de toda a frota alterada para ${speed} km/h com sucesso!`,
          data: updated
        });
      }

      // Atualização individual de um veículo específico
      const carro = String(body.carro || '').trim();
      const maxSpeed = body.max_speed !== undefined ? Math.max(20, Math.min(130, Number(body.max_speed))) : null;
      const rainMaxSpeed = body.rain_max_speed !== undefined ? Number(body.rain_max_speed) : null;

      if (!carro || maxSpeed === null) {
        return res.status(400).json({ ok: false, error: 'Parâmetros carro e max_speed são obrigatórios.' });
      }

      await sql`
        UPDATE vehicle_speed_limits
        SET max_speed = ${maxSpeed},
            rain_max_speed = COALESCE(${rainMaxSpeed}, rain_max_speed),
            updated_at = NOW()
        WHERE carro = ${carro}
      `;

      const rows = await sql`SELECT * FROM vehicle_speed_limits WHERE carro = ${carro} LIMIT 1`;
      return res.status(200).json({
        ok: true,
        message: `Limite de velocidade do Carro ${carro} alterado para ${maxSpeed} km/h!`,
        data: rows[0] || null
      });
    }

    return res.status(405).json({ ok: false, error: 'Método não permitido' });
  } catch (err) {
    console.error('Erro em api/speed-limits:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
};
