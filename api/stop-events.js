const { neon } = require('@neondatabase/serverless');

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!dbUrl) return res.status(500).json({ ok: false, error: 'DATABASE_URL não configurada' });
  const sql = neon(dbUrl);

  try {
    await sql`
      CREATE TABLE IF NOT EXISTS stop_events (
        id SERIAL PRIMARY KEY,
        stop_name TEXT NOT NULL,
        carro TEXT NOT NULL,
        lat DOUBLE PRECISION,
        lng DOUBLE PRECISION,
        stopped_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      const stopName = String(body?.stop_name || '').trim();
      const carro = String(body?.carro || '').trim();
      const lat = Number(body?.lat);
      const lng = Number(body?.lng);
      if (!stopName || !carro) {
        return res.status(400).json({ ok: false, error: 'stop_name e carro são obrigatórios' });
      }
      // Evita duplicar parada do mesmo carro no mesmo ponto em menos de 3 minutos
      const recent = await sql`
        SELECT id FROM stop_events
        WHERE stop_name = ${stopName} AND carro = ${carro}
          AND stopped_at > NOW() - INTERVAL '3 minutes'
        LIMIT 1
      `;
      if (recent.length > 0) {
        return res.status(200).json({ ok: true, deduplicated: true });
      }
      await sql`
        INSERT INTO stop_events (stop_name, carro, lat, lng)
        VALUES (${stopName}, ${carro}, ${Number.isFinite(lat) ? lat : null}, ${Number.isFinite(lng) ? lng : null})
      `;
      return res.status(200).json({ ok: true });
    }

    if (req.method === 'GET') {
      const dateStr = String(req.query?.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const carroFilter = String(req.query?.carro || '').trim();
      const rows = carroFilter
        ? await sql`
            SELECT id, stop_name, carro, lat, lng,
                   TO_CHAR(stopped_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS') AS horario
            FROM stop_events
            WHERE (stopped_at AT TIME ZONE 'America/Sao_Paulo')::date = ${dateStr}::date
              AND carro = ${carroFilter}
            ORDER BY stopped_at DESC
            LIMIT 500
          `
        : await sql`
            SELECT id, stop_name, carro, lat, lng,
                   TO_CHAR(stopped_at AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS') AS horario
            FROM stop_events
            WHERE (stopped_at AT TIME ZONE 'America/Sao_Paulo')::date = ${dateStr}::date
            ORDER BY stopped_at DESC
            LIMIT 500
          `;
      return res.status(200).json({ ok: true, date: dateStr, events: rows });
    }

    return res.status(405).json({ ok: false, error: 'Método não permitido' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
};
