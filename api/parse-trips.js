/**
 * Vercel Serverless Function — Parser de Viagens do Dia (Fallback Serverless)
 * Aceita POST com { text, fileName, fileBase64, targetDate }
 */

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { text, fileBase64, fileName, targetDate } = req.body || {};
    let rawText = text || '';

    // Se veio arquivo em base64 e não é PDF binário puro, tenta decodificar como texto (CSV, TSV, HTML/XLS)
    if (!rawText && fileBase64) {
      const buffer = Buffer.from(fileBase64, 'base64');
      rawText = buffer.toString('utf8');
      // Se for HTML disfarçado de XLS, limpa tags
      if (rawText.includes('<table') || rawText.includes('<tr')) {
        rawText = rawText
          .replace(/<style[\s\S]*?<\/style>/gi, '')
          .replace(/<script[\s\S]*?<\/script>/gi, '')
          .replace(/<\/tr>/gi, '\n')
          .replace(/<\/td>/gi, ' ')
          .replace(/<[^>]+>/g, ' ');
      }
    }

    if (!rawText || rawText.trim().length === 0) {
      return res.status(400).json({ error: 'Nenhum conteúdo ou texto enviado para análise.' });
    }

    let defaultDate = targetDate || new Date().toISOString().slice(0, 10);
    const dateMatch = rawText.match(/Auttran\s*-\s*(\d{2}\/\d{2}\/\d{4})/i) ||
                      rawText.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
    if (dateMatch) {
      const parts = dateMatch[1].split('/');
      if (parts.length === 3) {
        defaultDate = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
      }
    }

    function addMinutes(timeStr, m) {
      if (!timeStr || !timeStr.includes(':')) return '06:00';
      const [hh, mm] = timeStr.split(':').map(Number);
      const total = hh * 60 + mm + m;
      return String(Math.floor(total / 60) % 24).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
    }

    const normalizedText = rawText.replace(/[\t;]/g, ' ');
    const cittatiChunks = normalizedText.split(/(?=\b\d{4}\s+(?:Terminada|Iniciada|Fechando|Não Proc|Cancelada)\b)/i);
    const trips = [];

    if (cittatiChunks.length > 1) {
      cittatiChunks.forEach((chunk, idx) => {
        const matchCittati = chunk.match(/^\s*(\d{4})\s+(Terminada|Iniciada|Fechando|Não Proc|Cancelada)\b([\s\S]*)$/i);
        if (!matchCittati) return;

        const tid = Number(matchCittati[1]);
        const status = matchCittati[2];
        const rest = matchCittati[3];

        const carroMatch = rest.match(/\b(20[1-9]|21[1-3]|55[1-5]|57[1-3]|70[5-7]|77[1-9]|8670|90[5-9]|9170|96[1-7])\b/) ||
                           rest.match(/\b(\d{3,4})\b/);
        const carro = carroMatch ? carroMatch[1] : String(201 + (idx % 26));

        const cliMatch = rest.match(/\b(MIN|MUN|HSV|OI|TERM)\b/i);
        const cliente = cliMatch ? cliMatch[1].toUpperCase() : 'MUN';

        let motorista = 'Motorista Cittati';
        const motMatch = rest.match(/Santa Rita\s+([A-Za-zÀ-ÿ\s\.]+?)(?:\s{2,}|[A-Z]{3,}|ROTA|JD|PQ|TRANSF|SAÍDA|SAIDA|Kemel|Gopouv|Piment|Primav|São|GLP|Praça|VILA)/i) ||
                         rest.match(/\b(?:Condutor|Motorista)[:\s]+([A-Za-zÀ-ÿ\s\.]+)/i);
        if (motMatch && motMatch[1].trim().length > 2) {
          motorista = motMatch[1].trim();
        }

        const linhaMatch = rest.match(/\b(ROTA [A-F]\d*|JD\.CUM|JD\. NA|JD PRE|GOPOUV|Gopouv|TABOÃO|PIMENT|Piment|Kemel|CARMEL|PIRATI|São Mi|São Do|TRANSF|GLP- T|GLP|SAÍDA [A-Z]+|SAIDA [A-Z]+|PQ SAN|CID\. S|Brasil|Praça|VILA A|VL\. GA|PRIMAV|Primav)\b/i);
        const linhaName = linhaMatch ? linhaMatch[1] : 'Linha Operacional';

        const itinMatch = rest.match(/\b(Ida|Volta)\b/i);
        const itinerario = itinMatch ? itinMatch[1] : 'Ida';

        const times = rest.match(/\b\d{2}:\d{2}\b/g) || [];
        let chegadaOrbital = '--:--';
        let hProgInicio = '--:--';
        let hRealInicio = '--:--';
        let hProgFim = '--:--';
        let hRealFim = '--:--';
        let encerramentoReal = '--:--';

        if (times.length >= 6) {
          chegadaOrbital = times[0];
          hProgInicio = times[1];
          hRealInicio = times[2];
          hProgFim = times[3];
          hRealFim = times[4];
          encerramentoReal = times[5];
        } else if (times.length >= 4) {
          chegadaOrbital = times[0];
          hProgInicio = times[1];
          hRealInicio = times[2];
          hProgFim = times[3];
          hRealFim = times[3];
        } else if (times.length >= 2) {
          hProgInicio = times[0];
          hProgFim = times[1];
        } else if (times.length === 1) {
          hProgInicio = times[0];
        }

        trips.push({
          id: tid,
          date: defaultDate,
          carro,
          motorista,
          linha: `${linhaName} (${itinerario})`,
          itinerario,
          cliente,
          status,
          pontoInicial: linhaName,
          pontoFinal: `${cliente} Destino`,
          hProgInicio: hProgInicio !== '--:--' ? hProgInicio : '06:00',
          hRealInicio,
          chegadaOrbital,
          tolerancia: addMinutes(chegadaOrbital !== '--:--' ? chegadaOrbital : (hProgInicio !== '--:--' ? hProgInicio : '06:00'), 10),
          hProgFim: hProgFim !== '--:--' ? hProgFim : addMinutes(hProgInicio !== '--:--' ? hProgInicio : '06:00', 90),
          hRealFim,
          encerramentoReal,
          km: 24.5
        });
      });
    }

    return res.status(200).json({
      ok: true,
      total: trips.length,
      targetDate: defaultDate,
      trips
    });
  } catch (err) {
    console.error('Error parsing trips:', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
};
