/**
 * Vercel Serverless Function — Salva e distribui a chave Auttran no Neon PostgreSQL
 * Endpoint: POST /api/auttran-config & GET /api/auttran-config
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
        SELECT config_key, config_value, updated_at
        FROM system_config
        WHERE config_key IN ('auttran_sid', 'auttran_username', 'auttran_userid', 'auttran_city', 'auttran_enabled')
      `;
      const configMap = {};
      rows.forEach((r) => { configMap[r.config_key] = r.config_value; });
      return res.status(200).json({
        ok: true,
        sid: configMap['auttran_sid'] || 'b80d8b3595bf844d5eadfacdf66dd0f1',
        username: configMap['auttran_username'] || 'David.santos',
        userid: configMap['auttran_userid'] || '8',
        city: configMap['auttran_city'] || 'SANTARITATURISMO',
        enabled: configMap['auttran_enabled'] !== 'false',
        updatedAt: configMap['auttran_sid_updated'] || null
      });
    }

    if (req.method === 'POST') {
      let body = {};
      if (typeof req.body === 'string') {
        try { body = JSON.parse(req.body); } catch { body = {}; }
      } else if (req.body && typeof req.body === 'object') {
        body = req.body;
      }

      const sid = String(body.sid || '').trim();
      const username = String(body.username || 'David.santos').trim();
      const userid = String(body.userid || '8').trim();
      const city = String(body.city || 'SANTARITATURISMO').trim();
      const enabled = body.enabled !== false;

      if (sid) {
        await sql`
          INSERT INTO system_config (config_key, config_value, updated_at)
          VALUES ('auttran_sid', ${sid}, NOW())
          ON CONFLICT (config_key)
          DO UPDATE SET config_value = EXCLUDED.config_value, updated_at = NOW();
        `;
      }
      if (username) {
        await sql`
          INSERT INTO system_config (config_key, config_value, updated_at)
          VALUES ('auttran_username', ${username}, NOW())
          ON CONFLICT (config_key)
          DO UPDATE SET config_value = EXCLUDED.config_value, updated_at = NOW();
        `;
      }
      if (userid) {
        await sql`
          INSERT INTO system_config (config_key, config_value, updated_at)
          VALUES ('auttran_userid', ${userid}, NOW())
          ON CONFLICT (config_key)
          DO UPDATE SET config_value = EXCLUDED.config_value, updated_at = NOW();
        `;
      }
      if (city) {
        await sql`
          INSERT INTO system_config (config_key, config_value, updated_at)
          VALUES ('auttran_city', ${city}, NOW())
          ON CONFLICT (config_key)
          DO UPDATE SET config_value = EXCLUDED.config_value, updated_at = NOW();
        `;
      }

      return res.status(200).json({
        ok: true,
        message: 'Configuração salva no Neon DB com sucesso',
        sid: sid || 'b80d8b3595bf844d5eadfacdf66dd0f1',
        enabled
      });
    }

    return res.status(405).json({ ok: false, error: 'Método não permitido' });
  } catch (err) {
    console.error('Erro em auttran-config:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
};
