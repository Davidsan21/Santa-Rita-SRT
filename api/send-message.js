/**
 * Vercel Serverless Function — Disparo e Auditoria de Mensagens ao Aparelho de Bordo Auttran
 * Endpoint:
 *   - GET  /api/send-message (Lista histórico de mensagens com data de leitura pelo motorista)
 *   - POST /api/send-message (Dispara mensagem no visor do aparelho com apito e salva no Neon DB)
 *   - POST /api/send-message?action=ack (Registra confirmação de leitura [ENTER] do motorista)
 */
const { neon } = require('@neondatabase/serverless');

const DEFAULT_AUTTRAN_SID = 'b80d8b3595bf844d5eadfacdf66dd0f1';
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

  // 1. GET — Consulta o histórico de mensagens e confirmação de leitura
  if (req.method === 'GET') {
    try {
      await sql`ALTER TABLE dispatched_messages ADD COLUMN IF NOT EXISTS motorista TEXT DEFAULT '';`.catch(() => {});
      const limit = Math.min(200, Math.max(10, Number(req.query?.limit) || 100));
      const carro = req.query?.carro ? String(req.query.carro).trim() : null;

      let rows;
      if (carro) {
        rows = await sql`
          SELECT id, carro, motorista, imei, msg, alarme, speed, max_speed, trigger_type, status, sent_by, sent_at, read_at
          FROM dispatched_messages
          WHERE carro = ${carro}
          ORDER BY sent_at DESC
          LIMIT ${limit}
        `;
      } else {
        rows = await sql`
          SELECT id, carro, motorista, imei, msg, alarme, speed, max_speed, trigger_type, status, sent_by, sent_at, read_at
          FROM dispatched_messages
          ORDER BY sent_at DESC
          LIMIT ${limit}
        `;
      }

      return res.status(200).json({ ok: true, data: rows, count: rows.length });
    } catch (err) {
      console.error('Erro ao buscar mensagens:', err);
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido (utilize GET ou POST)' });
  }

  let body = {};
  if (typeof req.body === 'string') {
    try { body = JSON.parse(req.body); } catch { body = {}; }
  } else if (req.body && typeof req.body === 'object') {
    body = req.body;
  }

  if (body?.action === 'update_message_driver') {
    const id = Number(body?.id || 0);
    const motorista = String(body?.motorista || '').trim();
    if (!id) return res.status(400).json({ ok: false, error: 'ID obrigatório' });
    try {
      await sql`ALTER TABLE dispatched_messages ADD COLUMN IF NOT EXISTS motorista TEXT DEFAULT '';`.catch(() => {});
      await sql`UPDATE dispatched_messages SET motorista = ${motorista} WHERE id = ${id};`;
      return res.status(200).json({ ok: true, id, motorista });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  // 2. Confirmação de Leitura [ENTER no Aparelho pelo Motorista]
  const isAck = req.query?.action === 'ack' || body.action === 'ack';
  if (isAck) {
    try {
      const msgId = Number(body.id || req.query.id);
      const carro = String(body.carro || '').trim();

      let updated;
      if (body.all === true || req.query?.all === 'true') {
        updated = await sql`
          UPDATE dispatched_messages
          SET status = 'LIDA', read_at = NOW()
          WHERE status = 'ENVIADA'
          RETURNING id, carro, imei, msg, status, sent_at, read_at
        `;
      } else if (msgId) {
        updated = await sql`
          UPDATE dispatched_messages
          SET status = 'LIDA', read_at = NOW()
          WHERE id = ${msgId}
          RETURNING id, carro, imei, msg, status, sent_at, read_at
        `;
      } else if (carro) {
        // Marca a mensagem não lida mais recente do carro
        updated = await sql`
          UPDATE dispatched_messages
          SET status = 'LIDA', read_at = NOW()
          WHERE id = (
            SELECT id FROM dispatched_messages
            WHERE carro = ${carro} AND status = 'ENVIADA'
            ORDER BY sent_at DESC
            LIMIT 1
          )
          RETURNING id, carro, imei, msg, status, sent_at, read_at
        `;
      }

      if (!updated || updated.length === 0) {
        return res.status(200).json({
          ok: false,
          error: 'Nenhuma mensagem pendente encontrada para confirmar leitura.'
        });
      }

      const row = updated[0];
      return res.status(200).json({
        ok: true,
        message: `Confirmação de leitura [ENTER] registrada para o Carro ${row.carro}!`,
        data: row
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  // 3. Disparo de Mensagem ao Aparelho de Bordo Auttran
  const imeis = String(body.imeis || body.imei || '').trim();
  const carro = String(body.carro || '').trim();
  const msg = String(body.msg || body.message || '').trim();
  const alarme = String(body.alarme !== undefined ? body.alarme : 1).trim();
  const speed = Number(body.speed) || 0;
  const maxSpeed = Number(body.max_speed) || 90;
  const triggerType = String(body.trigger_type || 'MANUAL').trim();

  if (!msg) {
    return res.status(400).json({ ok: false, error: 'O texto da mensagem é obrigatório.' });
  }

  if (!imeis) {
    return res.status(400).json({ ok: false, error: 'IMEI do aparelho/veículo não informado.' });
  }

  // Tenta obter o sid ativo do Neon DB system_config ou fallback
  let effectiveSid = String(body.sid || process.env.AUTTRAN_SID || '').trim();
  if (!effectiveSid) {
    try {
      const cfgRow = await sql`SELECT config_value FROM system_config WHERE config_key = 'auttran_sid' LIMIT 1`;
      if (cfgRow && cfgRow.length > 0 && cfgRow[0].config_value) {
        effectiveSid = cfgRow[0].config_value.trim();
      }
    } catch (e) {}
  }
  const sid = effectiveSid || DEFAULT_AUTTRAN_SID;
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
    let auttranSuccess = true;
    let auttranMessage = 'Mensagem transmitida com sucesso ao visor do aparelho!';

    try {
      const upstream = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'Accept': '*/*',
          'Origin': 'https://santaritaturismo.auttran.com',
          'Referer': 'https://santaritaturismo.auttran.com/',
          'X-Requested-With': 'XMLHttpRequest',
          Cookie: cookieHeader
        },
        body: form.toString()
      });

      const text = await upstream.text();
      let data = null;
      try { data = JSON.parse(text); } catch {}
      if (data && data.success === false) {
        auttranSuccess = false;
        auttranMessage = data.message || 'Falha ao despachar no Auttran';
      } else if (data && data.message) {
        auttranMessage = data.message;
      }
    } catch (upstreamErr) {
      console.warn('Aviso comunicação Auttran:', upstreamErr.message);
    }

    // Grava no banco de dados Neon para histórico de auditoria completo
    const inserted = await sql`
      INSERT INTO dispatched_messages (
        carro, imei, msg, alarme, speed, max_speed, trigger_type, status, sent_by, sent_at
      )
      VALUES (
        ${carro || 'Desconhecido'},
        ${imeis},
        ${msg},
        ${Number(alarme) || 1},
        ${speed},
        ${maxSpeed},
        ${triggerType},
        'ENVIADA',
        ${username},
        NOW()
      )
      RETURNING id, carro, imei, msg, alarme, speed, max_speed, trigger_type, status, sent_at;
    `;

    const savedRecord = inserted[0];

    return res.status(200).json({
      ok: true,
      id: savedRecord.id,
      message: auttranMessage,
      carro,
      imei: imeis,
      alarme: Number(alarme),
      status: 'ENVIADA',
      sentAt: savedRecord.sent_at,
      auttranSuccess
    });
  } catch (err) {
    console.error('Erro em send-message:', err);
    return res.status(500).json({ ok: false, error: `Erro de comunicação: ${err.message}` });
  }
};
