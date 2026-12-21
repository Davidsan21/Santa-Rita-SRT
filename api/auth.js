/**
 * Vercel Serverless Function — Autenticação de Usuários no Neon (PostgreSQL)
 * Valida credenciais contra a tabela `system_users` no Neon.
 */

let neonClient = null;

function getSql() {
  if (neonClient) return neonClient;
  const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!dbUrl) return null;
  const { neon } = require('@neondatabase/serverless');
  neonClient = neon(dbUrl);
  return neonClient;
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }

  const action = String(body?.action || '').trim();
  const sql = getSql();

  if (action === 'list_users' || action === 'save_user' || action === 'delete_user') {
    if (!sql) return res.status(500).json({ ok: false, error: 'Banco de dados não configurado' });
    try {
      await sql`
        CREATE TABLE IF NOT EXISTS system_users (
          id SERIAL PRIMARY KEY,
          username VARCHAR(64) UNIQUE NOT NULL,
          password VARCHAR(255) NOT NULL,
          role VARCHAR(32) DEFAULT 'admin',
          allowed_clients TEXT DEFAULT '',
          allowed_routes TEXT DEFAULT '',
          allowed_features TEXT DEFAULT '',
          created_at TIMESTAMPTZ DEFAULT NOW(),
          last_login TIMESTAMPTZ
        )
      `;
      await sql`ALTER TABLE system_users ADD COLUMN IF NOT EXISTS allowed_clients TEXT DEFAULT ''`.catch(() => {});
      await sql`ALTER TABLE system_users ADD COLUMN IF NOT EXISTS allowed_routes TEXT DEFAULT ''`.catch(() => {});
      await sql`ALTER TABLE system_users ADD COLUMN IF NOT EXISTS allowed_features TEXT DEFAULT ''`.catch(() => {});
      if (action === 'list_users') {
        const users = await sql`
          SELECT id, username, role, COALESCE(allowed_clients, '') AS allowed_clients, COALESCE(allowed_routes, '') AS allowed_routes, COALESCE(allowed_features, '') AS allowed_features, last_login
          FROM system_users ORDER BY id ASC
        `;
        return res.status(200).json({ ok: true, users });
      }
      if (action === 'save_user') {
        const uName = String(body?.username || '').trim().toLowerCase();
        const uPass = String(body?.password || '').trim();
        const uRole = String(body?.role || 'operador').trim();
        const uClients = String(body?.allowed_clients || '').trim().toUpperCase();
        const uRoutes = String(body?.allowed_routes || '').trim();
        const uFeatures = String(body?.allowed_features || '').trim();
        if (!uName) return res.status(400).json({ ok: false, error: 'Informe o nome de usuário' });
        const existing = await sql`SELECT id FROM system_users WHERE LOWER(username) = ${uName} LIMIT 1`;
        if (existing.length > 0) {
          if (uPass) {
            await sql`
              UPDATE system_users
              SET password = ${uPass}, role = ${uRole}, allowed_clients = ${uClients}, allowed_routes = ${uRoutes}, allowed_features = ${uFeatures}
              WHERE id = ${existing[0].id}
            `;
          } else {
            await sql`
              UPDATE system_users
              SET role = ${uRole}, allowed_clients = ${uClients}, allowed_routes = ${uRoutes}, allowed_features = ${uFeatures}
              WHERE id = ${existing[0].id}
            `;
          }
        } else {
          if (!uPass) return res.status(400).json({ ok: false, error: 'Informe uma senha para o novo usuário' });
          await sql`
            INSERT INTO system_users (username, password, role, allowed_clients, allowed_routes, allowed_features)
            VALUES (${uName}, ${uPass}, ${uRole}, ${uClients}, ${uRoutes}, ${uFeatures})
          `;
        }
        return res.status(200).json({ ok: true });
      }
      if (action === 'delete_user') {
        const id = Number(body?.id);
        if (!id) return res.status(400).json({ ok: false, error: 'ID inválido' });
        await sql`DELETE FROM system_users WHERE id = ${id}`;
        return res.status(200).json({ ok: true });
      }
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  const username = String(body?.username || '').trim().toLowerCase();
  const password = String(body?.password || '').trim();

  if (!username || !password) {
    return res.status(400).json({ ok: false, error: 'Informe usuário e senha' });
  }

  try {
    if (sql) {
      // Garante que a tabela existe caso seja nova instância
      await sql`
        CREATE TABLE IF NOT EXISTS system_users (
          id SERIAL PRIMARY KEY,
          username VARCHAR(64) UNIQUE NOT NULL,
          password VARCHAR(255) NOT NULL,
          role VARCHAR(32) DEFAULT 'admin',
          created_at TIMESTAMPTZ DEFAULT NOW(),
          last_login TIMESTAMPTZ
        );
      `.catch(() => {});

      await sql`ALTER TABLE system_users ADD COLUMN IF NOT EXISTS allowed_clients TEXT DEFAULT ''`.catch(() => {});
      await sql`ALTER TABLE system_users ADD COLUMN IF NOT EXISTS allowed_routes TEXT DEFAULT ''`.catch(() => {});
      await sql`ALTER TABLE system_users ADD COLUMN IF NOT EXISTS allowed_features TEXT DEFAULT ''`.catch(() => {});

      const rows = await sql`
        SELECT id, username, role, COALESCE(allowed_clients, '') AS allowed_clients, COALESCE(allowed_routes, '') AS allowed_routes, COALESCE(allowed_features, '') AS allowed_features
        FROM system_users 
        WHERE LOWER(username) = ${username} AND password = ${password}
        LIMIT 1
      `;

      if (rows && rows.length > 0) {
        const user = rows[0];
        sql`UPDATE system_users SET last_login = NOW() WHERE id = ${user.id}`.catch(() => {});
        const token = `srt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        return res.status(200).json({
          ok: true,
          token,
          user: {
            id: user.id,
            username: user.username,
            role: user.role,
            allowed_clients: user.allowed_clients || '',
            allowed_routes: user.allowed_routes || '',
            allowed_features: user.allowed_features || ''
          },
          source: 'neon_database'
        });
      }
    }
  } catch (err) {
    console.error('Neon auth error:', err.message);
  }

  // Fallback seguro de emergência para as credenciais oficiais
  const isMasterUser =
    (username === 'santarita' && (password === 'santarita22' || password === 'santarita')) ||
    (username === 'david.santos' && (password === 'santarita22' || password === 'santarita')) ||
    (username === 'david' && (password === 'santarita22' || password === 'santarita')) ||
    (username === 'admin' && (password === 'santarita22' || password === 'santarita'));

  if (isMasterUser) {
    const token = `srt_${Date.now()}_fallback`;
    return res.status(200).json({
      ok: true,
      token,
      user: {
        username: username,
        role: 'admin'
      },
      source: 'fallback'
    });
  }

  return res.status(401).json({ ok: false, error: 'Usuário ou senha incorretos' });
};

