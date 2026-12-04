/**
 * Vercel Serverless Function — Ponte somente leitura para Viagens do Dia da Auttran
 * (cdfmodules/viagensdodia.php?f=read · op=viagensdodiamypost)
 */
const https = require('https');

const DEFAULT_AUTTRAN_SID = 'cc831f8228aa613dbba8eddfca774d62';
const DEFAULT_NEON_URL =
  'postgresql://neondb_owner:npg_GkmxUb3EDR0O@ep-lively-thunder-b6w3ew0m-pooler.c-2.sa-east-1.aws.neon.tech/neondb?sslmode=require';

function hhmmFromTs(ts) {
  if (!ts || typeof ts !== 'string') return '';
  if (ts.startsWith('0000-00-00') || /\b00:00:00\b/.test(ts)) return '';
  const m = ts.match(/\b(\d{2}:\d{2})/);
  return m && m[1] !== '00:00' ? m[1] : '';
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método não permitido' });
  }

  let body = {};
  if (req.method === 'POST') {
    if (typeof req.body === 'string') {
      try { body = JSON.parse(req.body); } catch { body = {}; }
    } else if (req.body && typeof req.body === 'object') {
      body = req.body;
    }
  }

  const dateStr = String(req.query?.date || body?.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  let sid = String(body?.sid || req.query?.sid || process.env.AUTTRAN_SID || '').trim();

  if (!sid) {
    try {
      const { neon } = require('@neondatabase/serverless');
      const sql = neon(process.env.DATABASE_URL || process.env.POSTGRES_URL || DEFAULT_NEON_URL);
      const rows = await sql`SELECT config_value FROM system_config WHERE config_key = 'auttran_sid' LIMIT 1`;
      if (rows?.[0]?.config_value) sid = rows[0].config_value.trim();
    } catch (e) {}
  }
  sid = sid || DEFAULT_AUTTRAN_SID;

  const username = String(body?.username || process.env.AUTTRAN_USERNAME || 'David.santos').trim();
  const userid = String(body?.userid || process.env.AUTTRAN_USERID || '8').trim();
  const city = String(body?.city || process.env.AUTTRAN_CITY || 'SANTARITATURISMO').trim();

  const form = new URLSearchParams({
    op: 'viagensdodiamypost',
    sid,
    city,
    userid,
    username,
    reverse: '0',
    diafiscal: dateStr,
    page: '1',
    start: '0',
    limit: '500'
  }).toString();

  try {
    const dc = Date.now();
    const postAuttran = (pathStr, formStr) => new Promise((resolve, reject) => {
      const reqHttps = https.request(
        {
          hostname: 'santaritaturismo.auttran.com',
          port: 443,
          path: pathStr,
          method: 'POST',
          rejectUnauthorized: false,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'Content-Length': Buffer.byteLength(formStr),
            'Accept': '*/*',
            'Origin': 'https://santaritaturismo.auttran.com',
            'Referer': 'https://santaritaturismo.auttran.com/',
            'X-Requested-With': 'XMLHttpRequest',
            'Cookie': `ICSSANTARITATURISMO=${sid}`
          }
        },
        (resp) => {
          let raw = '';
          resp.on('data', (c) => { raw += c; });
          resp.on('end', () => {
            try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
          });
        }
      );
      reqHttps.setTimeout(15000, () => reqHttps.destroy(new Error('Timeout Auttran Viagens')));
      reqHttps.on('error', reject);
      reqHttps.write(formStr);
      reqHttps.end();
    });

    const motForm = new URLSearchParams({
      op: 'motoristasmypost',
      sid,
      city,
      userid,
      username,
      page: '1',
      start: '0',
      limit: '200'
    }).toString();

    const [data, motData] = await Promise.all([
      postAuttran(`/cdfmodules/viagensdodia.php?f=read&_dc=${dc}`, form),
      postAuttran(`/cdfmodules/motoristas.php?f=read&_dc=${dc}`, motForm).catch(() => null)
    ]);

    if (!data || !data.success || !Array.isArray(data.data)) {
      return res.status(200).json({ ok: false, error: data?.message || 'Sessão inválida ou sem dados na Auttran' });
    }

    const driverById = {};
    (motData?.data || []).forEach((m) => {
      if (m && m.id) driverById[String(m.id)] = String(m.apelido || m.nome || '').trim();
    });

    const trips = data.data.map((r) => {
      const hProgInicio = hhmmFromTs(r.horapartida);
      const hRealInicio = hhmmFromTs(r.horarealp);
      const hProgFim = hhmmFromTs(r.horadestino);
      const hRealFim = hhmmFromTs(r.horareald);
      const pronto = hhmmFromTs(r.horaready);

      let status = 'Programada';
      if (hRealFim) status = 'Terminada';
      else if (hRealInicio) status = 'Iniciada';

      return {
        tripId: `auttran_${r.id}`,
        auttranId: String(r.id || ''),
        date: dateStr,
        idveic: String(r.idveic || ''),
        mmotorista: String(r.mmotorista || ''),
        motorista: driverById[String(r.mmotorista || '')] || '',
        linha: String(r.linha || r.tabname || '').trim(),
        tabname: String(r.tabname || '').trim(),
        itinerario: String(r.tipoitiner || 'Ida').trim(),
        sentido: String(r.tipoitiner || 'Ida').trim(),
        pronto,
        hProgInicio,
        hRealInicio,
        hProgFim,
        hRealFim,
        kmViagem: Number(r.km || 0),
        km: Number(r.km || 0),
        tempoViagem: String(r.durac || '').slice(0, 5),
        status,
        obs: String(r.obs || '').trim()
      };
    });

    return res.status(200).json({
      ok: true,
      date: dateStr,
      total: Number(data.total || trips.length),
      trips
    });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err.message });
  }
};
