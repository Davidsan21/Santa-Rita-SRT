/**
 * Vercel Serverless Function — Disparo Oficial de Mensagens para o Veículo via Auttran
 * Endpoint: POST /api/send-message
 *
 * Conecta diretamente ao módulo de despacho do Auttran:
 * https://santaritaturismo.auttran.com/cdfmodules/statcarmoto.php?f=msg
 */

const DEFAULT_AUTTRAN_SID = '7c1d34b4c8d461d50d895cbfeed28214';
const DEFAULT_NEON_URL =
  'postgresql://neondb_owner:npg_GkmxUb3EDR0O@ep-lively-thunder-b6w3ew0m-pooler.c-2.sa-east-1.aws.neon.tech/neondb?sslmode=require';

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido (utilize POST)' });
  }

  let body = {};
  if (typeof req.body === 'string') {
    try {
      body = JSON.parse(req.body);
    } catch {
      body = {};
    }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body;
  }

  const imeis = String(body.imeis || body.imei || '').trim();
  const carro = String(body.carro || '').trim();
  const msg = String(body.msg || body.message || '').trim();
  const alarme = String(body.alarme !== undefined ? body.alarme : 1).trim();

  if (!msg) {
    return res.status(400).json({ ok: false, error: 'O texto da mensagem é obrigatório.' });
  }

  if (!imeis) {
    return res.status(400).json({ ok: false, error: 'IMEI do aparelho/veículo não informado.' });
  }

  const sid = String(body.sid || process.env.AUTTRAN_SID || DEFAULT_AUTTRAN_SID).trim();
  const username = String(body.username || process.env.AUTTRAN_USERNAME || 'David.santos').trim();
  const userid = String(body.userid || process.env.AUTTRAN_USERID || '8').trim();
  const city = String(body.city || process.env.AUTTRAN_CITY || 'SANTARITATURISMO').trim();

  try {
    const url = 'https://santaritaturismo.auttran.com/cdfmodules/statcarmoto.php?f=msg';
    const form = new URLSearchParams({
      op: 'statcarmotomypost',
      sid,
      city,
      userid,
      username,
      imeis,
      msg,
      alarme
    });

    const cookieHeader = `ICS${city}=${sid}`;

    const upstream = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'Accept': '*/*',
        'Origin': 'https://santaritaturismo.auttran.com',
        'Referer': 'https://santaritaturismo.auttran.com/',
        'X-Requested-With': 'XMLHttpRequest',
        'Cookie': cookieHeader
      },
      body: form.toString()
    });

    const text = await upstream.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return res.status(502).json({
        ok: false,
        error: 'Resposta inválida do servidor Auttran',
        raw: text.slice(0, 300)
      });
    }

    if (!data.success) {
      return res.status(200).json({
        ok: false,
        error: data.message || 'Falha ao despachar mensagem no Auttran',
        data
      });
    }

    // Registro no banco de dados Neon para histórico de auditoria
    const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || DEFAULT_NEON_URL;
    if (dbUrl) {
      try {
        const { neon } = require('@neondatabase/serverless');
        const sql = neon(dbUrl);
        await sql`
          CREATE TABLE IF NOT EXISTS dispatched_messages (
            id SERIAL PRIMARY KEY,
            carro VARCHAR(50),
            imei VARCHAR(50),
            msg TEXT,
            alarme INT DEFAULT 0,
            sent_by VARCHAR(100),
            created_at TIMESTAMPTZ DEFAULT NOW()
          );
        `;
        await sql`
          INSERT INTO dispatched_messages (carro, imei, msg, alarme, sent_by)
          VALUES (${carro || 'Desconhecido'}, ${imeis}, ${msg}, ${Number(alarme) || 0}, ${username});
        `;
      } catch (dbErr) {
        // Log de erro no DB sem travar a resposta positiva ao usuário
        console.error('Erro ao salvar no Neon:', dbErr.message);
      }
    }

    return res.status(200).json({
      ok: true,
      message: data.message || 'Mensagem enviada com sucesso ao veículo!',
      carro,
      imei: imeis,
      sentAt: new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour12: false })
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: `Erro de comunicação: ${err.message}`
    });
  }
};
