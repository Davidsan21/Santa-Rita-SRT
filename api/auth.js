/**
 * Vercel Serverless Function — Autenticação de Usuários no Neon (PostgreSQL)
 * Valida credenciais contra a tabela `system_users` no Neon.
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

  const username = String(body?.username || '').trim().toLowerCase();
  const password = String(body?.password || '').trim();

  if (!username || !password) {
    return res.status(400).json({ ok: false, error: 'Informe usuário e senha' });
  }

  const sql = getSql();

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

      const rows = await sql`
        SELECT id, username, role 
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
            role: user.role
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

