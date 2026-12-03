/**
 * Vercel Serverless Function — Ponte somente leitura para Auttran (statcarmoto.php?f=read)
 * Funciona sem dependências externas (Node.js 18+ nativo na Vercel).
 */
module.exports = async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ ok: false, lastError: 'Método não permitido' });
  }

  let body = {};
  if (req.method === 'POST') {
    if (typeof req.body === 'string') {
      try { body = JSON.parse(req.body); } catch { body = {}; }
    } else if (req.body && typeof req.body === 'object') {
      body = req.body;
    }
  }

  const DEFAULT_AUTTRAN_SID = 'b80d8b3595bf844d5eadfacdf66dd0f1';
  const DEFAULT_NEON_URL =
    'postgresql://neondb_owner:npg_GkmxUb3EDR0O@ep-lively-thunder-b6w3ew0m-pooler.c-2.sa-east-1.aws.neon.tech/neondb?sslmode=require';

  let effectiveSid = String(body?.sid || req.query?.sid || process.env.AUTTRAN_SID || '').trim();

  // Se o SID não veio no request, busca do banco Neon PostgreSQL (system_config)
  if (!effectiveSid || effectiveSid === DEFAULT_AUTTRAN_SID) {
    try {
      const { neon } = require('@neondatabase/serverless');
      const sql = neon(process.env.DATABASE_URL || process.env.POSTGRES_URL || DEFAULT_NEON_URL);
      const rows = await sql`SELECT config_value FROM system_config WHERE config_key = 'auttran_sid' LIMIT 1`;
      if (rows && rows.length > 0 && rows[0].config_value) {
        effectiveSid = rows[0].config_value.trim();
      }
    } catch (e) {
      // Mantém o fallback local se o banco falhar
    }
  }

  const sid = effectiveSid || DEFAULT_AUTTRAN_SID;
  const username = String(body.username || process.env.AUTTRAN_USERNAME || 'David.santos').trim();
  const userid = String(body.userid || process.env.AUTTRAN_USERID || '8').trim();
  const city = String(body.city || process.env.AUTTRAN_CITY || 'SANTARITATURISMO').trim();
  const customCookie = String(body.cookie || process.env.AUTTRAN_COOKIE || '').trim();

  if (!sid) {
    return res.status(200).json({
      ok: false,
      hasEnvSid: Boolean(process.env.AUTTRAN_SID),
      lastError: 'Informe o sid no painel ou configure AUTTRAN_SID na Vercel.'
    });
  }

  try {
    const dc = Date.now();
    const url = `https://santaritaturismo.auttran.com/cdfmodules/statcarmoto.php?f=read&_dc=${dc}`;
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

    const cookieHeader = customCookie
      ? (customCookie.includes('ICS') ? customCookie : `ICS${city}=${sid}; ${customCookie}`)
      : `ICS${city}=${sid}`;

    const https = require('https');
    const text = await new Promise((resolve, reject) => {
      const payload = form.toString();
      const reqHttps = https.request(
        {
          hostname: 'santaritaturismo.auttran.com',
          port: 443,
          path: `/cdfmodules/statcarmoto.php?f=read&_dc=${dc}`,
          method: 'POST',
          rejectUnauthorized: false,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'Content-Length': Buffer.byteLength(payload),
            'Accept': '*/*',
            'Origin': 'https://santaritaturismo.auttran.com',
            'Referer': 'https://santaritaturismo.auttran.com/',
            'X-Requested-With': 'XMLHttpRequest',
            'Cookie': cookieHeader
          }
        },
        (resp) => {
          let raw = '';
          resp.on('data', (chunk) => { raw += chunk; });
          resp.on('end', () => resolve(raw));
        }
      );
      reqHttps.setTimeout(15000, () => reqHttps.destroy(new Error('Timeout Auttran')));
      reqHttps.on('error', reject);
      reqHttps.write(payload);
      reqHttps.end();
    });
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return res.status(502).json({ ok: false, lastError: 'Resposta inválida do Auttran' });
    }

    if (!data.success || !Array.isArray(data.data)) {
      return res.status(200).json({
        ok: false,
        lastError: data.message || 'Sessão inválida ou expirada no Auttran'
      });
    }

    const toNum = (v, fb = 0) => {
      const n = Number(String(v ?? '').replace(',', '.'));
      return Number.isFinite(n) ? n : fb;
    };

    const nowTime = new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour12: false });
    const updates = data.data
      .filter((r) => r.imei && r.lat && r.lon)
      .map((r) => ({
        imei: String(r.imei),
        idveic: String(r.idveic || ''),
        carro: String(r.frota || ''),
        lat: toNum(r.lat),
        lon: toNum(r.lon),
        speed: toNum(r.veloc, 0),
        ignicao: toNum(r.IGN, 0),
        motor: toNum(r.MOTOR, 0),
        limpador: toNum(r.LIMPADOR, 0),
        porta: toNum(r.PORTA, 0),
        sats: toNum(r.sats, 0),
        hdop: toNum(r.hdop, 0.7),
        odometro: Math.round(toNum(r.odokm, 0)),
        cnx: toNum(r.logged, 0),
        gps: toNum(r.gps, 0),
        soq: toNum(r.sock_in_use, 1),
        avl: String(r.lcontato || ''),
        pos: String(r.lpos || ''),
        cliente: String(r.cliente || ''),
        linha: String(r.linha || ''),
        tipo: String(r.viagem || ''),
        passageiros: toNum(r.qtpassag, 0),
        capac: toNum(r.capacidade, 0),
        driver: String(r.lmoto || ''),
        tstamp: String(r.tstamp || ''),
        source: 'Auttran Ao Vivo (Vercel)',
        receivedAt: nowTime
      }));

    // Gravação automática assíncrona no Neon Postgres e checagem de excesso de velocidade
    const defaultNeonUrl =
      'postgresql://neondb_owner:npg_GkmxUb3EDR0O@ep-lively-thunder-b6w3ew0m-pooler.c-2.sa-east-1.aws.neon.tech/neondb?sslmode=require';
    const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || defaultNeonUrl;
    if (dbUrl && updates.length > 0) {
      try {
        const { neon } = require('@neondatabase/serverless');
        const sql = neon(dbUrl);
        const today = new Date().toISOString().slice(0, 10);

        // 1. Grava histórico de telemetria
        Promise.all(
          updates
            .filter((u) => u.carro && u.lat && u.lon)
            .map((u) =>
              sql`
                INSERT INTO telemetry_history (carro, lat, lng, speed, ignicao, odometro, date_iso)
                VALUES (${u.carro}, ${u.lat}, ${u.lon}, ${u.speed}, ${u.ignicao}, ${u.odometro}, ${today})
              `
            )
        ).catch(() => {});

        // 2. Checagem inteligente de excesso de velocidade & disparo automático no aparelho
        (async () => {
          try {
            const limits = await sql`SELECT carro, imei, max_speed FROM vehicle_speed_limits`;
            const limitMap = {};
            limits.forEach((l) => { limitMap[l.carro] = Number(l.max_speed) || 90; });

            for (const u of updates) {
              const maxAllowed = limitMap[u.carro] || (u.carro === '205' ? 60 : 90);
              u.maxSpeed = maxAllowed;

              if (u.speed > maxAllowed && u.imei) {
                u.isOverspeed = true;
                // Cooldown: verifica se já enviou alerta nos últimos 3 minutos para este carro
                const recentAlerts = await sql`
                  SELECT id FROM dispatched_messages
                  WHERE carro = ${u.carro}
                    AND trigger_type = 'EXCESSO_VELOCIDADE'
                    AND sent_at > NOW() - INTERVAL '3 minutes'
                  LIMIT 1
                `;

                if (!recentAlerts || recentAlerts.length === 0) {
                  const alertMsg = `ALERTA: Velocidade ${u.speed} km/h acima do limite (${maxAllowed} km/h)! Reduza e aperte ENTER.`;
                  // Envia via Auttran com alarme sonoro ativado (alarme: 1)
                  try {
                    const formMsg = new URLSearchParams({
                      op: 'statcarmotomypost',
                      sid,
                      city,
                      userid,
                      username,
                      imeis: u.imei,
                      msg: alertMsg,
                      alarme: '1'
                    });
                    await fetch('https://santaritaturismo.auttran.com/cdfmodules/statcarmoto.php?f=msg', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                        'Cookie': `ICS${city}=${sid}`
                      },
                      body: formMsg.toString()
                    });
                  } catch (e) {}

                  // Registra no banco de dados Neon
                  await sql`
                    INSERT INTO dispatched_messages (
                      carro, imei, msg, alarme, speed, max_speed, trigger_type, status, sent_by, sent_at
                    )
                    VALUES (
                      ${u.carro}, ${u.imei}, ${alertMsg}, 1, ${u.speed}, ${maxAllowed}, 'EXCESSO_VELOCIDADE', 'ENVIADA', 'Sistema CCO (Automático)', NOW()
                    )
                  `;
                }
              }
            }
          } catch (speedErr) {
            console.error('Erro na checagem de velocidade:', speedErr.message);
          }
        })().catch(() => {});
      } catch (e) {}
    }

    return res.status(200).json({
      ok: true,
      lastSync: nowTime,
      lastTotal: updates.length,
      updates
    });
  } catch (err) {
    return res.status(502).json({ ok: false, lastError: err.message });
  }
};

