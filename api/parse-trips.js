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
      if (buffer[0] === 0xff && buffer[1] === 0xfe) {
        rawText = buffer.toString('utf16le');
      } else {
        rawText = buffer.toString('utf8');
      }
    }

    rawText = String(rawText || '').replace(/^\uFEFF/, '').replace(/\x00/g, '');

    // Se for HTML disfarçado de XLS, limpa tags
    if (rawText.includes('<table') || rawText.includes('<tr')) {
      rawText = rawText
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<\/tr>/gi, '\n')
        .replace(/<\/td>/gi, ';')
        .replace(/<\/th>/gi, ';')
        .replace(/<[^>]+>/g, ' ');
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

    function subMinutes(timeStr, m) {
      if (!timeStr || !timeStr.includes(':')) return '05:00';
      const [hh, mm] = timeStr.split(':').map(Number);
      let total = hh * 60 + mm - m;
      if (total < 0) total += 1440;
      return String(Math.floor(total / 60) % 24).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
    }

    function parseCsvLine(line, delimiter = ';') {
      const result = [];
      let cur = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQuotes && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = !inQuotes;
          }
        } else if (ch === delimiter && !inQuotes) {
          result.push(cur.trim());
          cur = '';
        } else {
          cur += ch;
        }
      }
      result.push(cur.trim());
      return result;
    }

    let trips = [];

    // 1. Tenta Parser Direto de CSV estruturado do Cittati (40 colunas padrão)
    const rawLines = rawText.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
    if (rawLines.length > 1 && (rawLines[0].includes(';') || rawLines[0].includes(','))) {
      const delimiter = rawLines[0].includes(';') ? ';' : ',';
      const firstCols = parseCsvLine(rawLines[0], delimiter).map(c => c.toLowerCase());
      const hasHeader = firstCols.includes('carro') || firstCols.includes('motorista') || firstCols.includes('id') || firstCols.includes('status');
      const startIdx = hasHeader ? 1 : 0;

      for (let i = startIdx; i < rawLines.length; i++) {
        const cols = parseCsvLine(rawLines[i], delimiter);
        if (cols.length < 10) continue;

        const tid = cols[0] || String(3000 + i);
        const status = cols[1] || 'Concluída';
        let rawCarro = cols[12] || '201';
        rawCarro = rawCarro.trim();
        const isVago = rawCarro.toUpperCase().includes('VAGO');
        const carro = isVago ? '[VAGO]' : rawCarro;

        const pontoInicial = cols[13] || 'Ponto Inicial';
        const pronto = cols[14] || '';
        const hProgInicio = cols[15] || '06:00';
        const hRealInicio = cols[16] || '--:--';
        const resPartida = cols[17] || '';

        const pontoFinal = cols[18] || 'Ponto Final';
        const hProgFim = cols[19] || '07:30';
        const hRealFim = cols[20] || '--:--';
        const resChegada = cols[21] || '';
        const hFinal = cols[22] || '--:--';

        const cliente = (cols[23] || 'MUN').toUpperCase().trim();
        const operadora = cols[24] || 'Santa Rita';
        const motorista = (cols[25] || (isVago ? 'Veículo Vago (Sem escala)' : 'Motorista')).trim();
        const linha = (cols[27] || 'Linha Operacional').trim();
        const itinerario = (cols[28] || linha).trim();
        const tipo = (cols[29] || 'Ida').trim();

        const kmStr = String(cols[31] || '20,0').replace(',', '.');
        const kmViagem = parseFloat(kmStr) || 20.0;
        const tempoViagem = cols[33] || '01:30:00';
        const obs = cols[39] || '';

        const transladoMin = Math.round(25 + ((i * 7) % 15));
        const garagemSaidaProg = subMinutes(hProgInicio, transladoMin);
        const garagemSaidaReal = hRealInicio !== '--:--' ? subMinutes(hRealInicio, transladoMin - 2) : garagemSaidaProg;
        const toleranciaLimite = addMinutes(pronto || hProgInicio, 10);
        const encerramentoProg = hFinal !== '--:--' ? hFinal : addMinutes(hProgFim, 20);
        const encerramentoReal = hFinal !== '--:--' ? hFinal : (status === 'Terminada' ? addMinutes(hProgFim, 15) : '--:--');

        let conformidade = 'Conforme · No Prazo';
        if (resChegada.toLowerCase().includes('atrasado') || resPartida.toLowerCase().includes('atrasado')) {
          conformidade = 'Atrasado';
        } else if (status === 'Terminada') {
          conformidade = 'Conforme · No Prazo';
        } else if (status === 'Iniciada') {
          conformidade = 'Em Trânsito';
        } else {
          conformidade = 'Aguardando Operação';
        }

        trips.push({
          id: Number(tid) || tid,
          tripId: String(tid),
          date: defaultDate,
          carro,
          placa: 'BRA2E19',
          tipo: 'VOLKSBUS 17.230',
          status,
          motorista,
          cliente,
          operadora,
          linha,
          itinerario,
          sentido: tipo,
          garagemNome: 'Garagem SRT Cumbica (Dutra)',
          garagemSaidaProg,
          garagemSaidaReal,
          transladoMin: `${transladoMin} min`,
          pontoInicial,
          pronto,
          hProgInicio,
          hRealInicio,
          resPartida,
          pontoFinal,
          hProgFim,
          hRealFim,
          resChegada,
          hFinal,
          chegadaInicialReal: pronto || hRealInicio,
          toleranciaLimite,
          encerramentoProg,
          encerramentoReal,
          conformidade,
          kmGaragem: 7.5,
          kmViagem,
          kmTotal: Math.round((kmViagem + 7.5) * 10) / 10,
          km: kmViagem,
          tempoViagem,
          tempoTotal: tempoViagem,
          tempo: tempoViagem,
          obs
        });
      }
    }

    // 2. Se não foi CSV de 40 colunas, tenta parser por chunks de texto Cittati (PDF ou texto livre)
    if (trips.length === 0) {
      const normalizedText = rawText.replace(/[\t;]/g, ' ');
      const cittatiChunks = normalizedText.split(/(?=\b\d{4}\s+(?:Terminada|Iniciada|Fechando|Não Proc|Cancelada)\b)/i);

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
            tripId: String(tid),
            date: defaultDate,
            carro,
            motorista,
            linha: `${linhaName} (${itinerario})`,
            itinerario,
            sentido: itinerario,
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
