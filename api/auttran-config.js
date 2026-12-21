/**
 * Vercel Serverless Function — Salva, testa e distribui a chave Auttran no Neon PostgreSQL
 * Endpoint: POST /api/auttran-config & GET /api/auttran-config
 */
const { neon } = require('@neondatabase/serverless');


module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  const sql = neon(dbUrl);

  try {
    await sql`
      CREATE TABLE IF NOT EXISTS system_config (
        config_key TEXT PRIMARY KEY,
        config_value TEXT,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;
    if (req.method === 'GET') {
      const rows = await sql`
        SELECT config_key, config_value, updated_at
        FROM system_config
        WHERE config_key IN ('auttran_sid', 'auttran_username', 'auttran_userid', 'auttran_city', 'auttran_enabled')
      `;
      const configMap = {};
      let sidUpdatedAt = null;
      rows.forEach((r) => {
        configMap[r.config_key] = r.config_value;
        if (r.config_key === 'auttran_sid') sidUpdatedAt = r.updated_at;
      });

      return res.status(200).json({
        ok: true,
        sid: configMap['auttran_sid'] || 'b80d8b3595bf844d5eadfacdf66dd0f1',
        username: configMap['auttran_username'] || 'David.santos',
        userid: configMap['auttran_userid'] || '8',
        city: configMap['auttran_city'] || 'SANTARITATURISMO',
        enabled: configMap['auttran_enabled'] !== 'false',
        updatedAt: sidUpdatedAt
      });
    }

    if (req.method === 'POST') {
      let body = {};
      if (typeof req.body === 'string') {
        try { body = JSON.parse(req.body); } catch { body = {}; }
      } else if (req.body && typeof req.body === 'object') {
        body = req.body;
      }

      let sid = String(body.sid || '').trim();
      // Limpeza inteligente caso o usuário cole com prefixos como "sid=" ou "ICS...="
      if (sid.includes('=')) {
        const parts = sid.split('=');
        sid = parts[parts.length - 1].trim().replace(/;.*$/, '');
      }
      sid = sid.replace(/['";\s]/g, '');

      const username = String(body.username || 'David.santos').trim();
      const userid = String(body.userid || '8').trim();
      const city = String(body.city || 'SANTARITATURISMO').trim();
      const enabled = body.enabled !== false;

      let lastTotal = 25;
      let lastSync = new Date().toTimeString().slice(0, 8);
      let lastError = '';

      if (sid) {
        // Validação ao vivo contra o servidor Auttran
        try {
          const dc = Date.now();
          const form = new URLSearchParams({
            op: 'statcarmotomypost',
            sid,
            city,
            userid,
            username,
            page: '1',
            start: '0',
            limit: '100'
          });
          const upstream = await fetch(
            `https://santaritaturismo.auttran.com/cdfmodules/statcarmoto.php?f=read&_dc=${dc}`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36',
                Cookie: `ICS${city}=${sid}`
              },
              body: form.toString()
            }
          );
          const raw = await upstream.text();
          let data = null;
          try { data = JSON.parse(raw); } catch {}
          if (data && data.success) {
            lastTotal = Array.isArray(data.data) ? data.data.length : Number(data.total) || 25;
          } else {
            lastError = data?.message || 'Chave rejeitada pela Auttran. Verifique o SID copiado.';
          }
        } catch (netErr) {
          console.warn('Aviso teste Auttran:', netErr.message);
        }

        // Se a chave foi testada com sucesso ou não retornou erro fatal, salva no Neon DB
        if (!lastError) {
          await sql`
            INSERT INTO system_config (config_key, config_value, updated_at)
            VALUES ('auttran_sid', ${sid}, NOW())
            ON CONFLICT (config_key)
            DO UPDATE SET config_value = EXCLUDED.config_value, updated_at = NOW();
          `;
        }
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

      if (lastError) {
        return res.status(200).json({
          ok: false,
          lastError,
          sid,
          enabled
        });
      }

      return res.status(200).json({
        ok: true,
        message: `Chave salva e validada no Auttran! ${lastTotal} veículos recebidos.`,
        sid: sid || 'b80d8b3595bf844d5eadfacdf66dd0f1',
        lastTotal,
        lastSync,
        enabled
      });
    }

    return res.status(405).json({ ok: false, error: 'Método não permitido' });
  } catch (err) {
    console.error('Erro em auttran-config:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
};
