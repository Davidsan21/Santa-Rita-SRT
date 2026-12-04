/**
 * Vercel Serverless Function — Armazenamento e Consulta de Relatórios Diários no Neon (PostgreSQL)
 * Tabela: `daily_reports`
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

async function ensureTable(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS daily_reports (
      id SERIAL PRIMARY KEY,
      report_date DATE NOT NULL,
      carro VARCHAR(32) NOT NULL,
      placa VARCHAR(32),
      tipo VARCHAR(64),
      motorista VARCHAR(128),
      cliente VARCHAR(32),
      linha VARCHAR(255),
      itinerario VARCHAR(64),
      garagem_nome VARCHAR(128) DEFAULT 'Garagem SRT Cumbica (Dutra)',
      garagem_saida_prog VARCHAR(16),
      garagem_saida_real VARCHAR(16),
      translado_min VARCHAR(32),
      ponto_inicial VARCHAR(128),
      h_prog_inicio VARCHAR(16),
      h_real_inicio VARCHAR(16),
      ponto_final VARCHAR(128),
      h_prog_fim VARCHAR(16),
      h_real_fim VARCHAR(16),
      km_garagem NUMERIC(8,2) DEFAULT 0,
      km_viagem NUMERIC(8,2) DEFAULT 0,
      km_total NUMERIC(8,2) DEFAULT 0,
      tempo_viagem VARCHAR(32),
      tempo_total VARCHAR(32),
      status VARCHAR(64),
      raw_json JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `;

  await sql`ALTER TABLE daily_reports DROP CONSTRAINT IF EXISTS daily_reports_report_date_carro_linha_key;`.catch(() => {});
  await sql`DROP INDEX IF EXISTS idx_daily_reports_unique_trip;`.catch(() => {});
  await sql`CREATE INDEX IF NOT EXISTS idx_daily_reports_lookup ON daily_reports(report_date, carro, linha);`.catch(() => {});
  await sql`CREATE INDEX IF NOT EXISTS idx_daily_reports_date ON daily_reports(report_date);`.catch(() => {});
  await sql`CREATE INDEX IF NOT EXISTS idx_daily_reports_carro ON daily_reports(carro);`.catch(() => {});

  // Colunas especializadas para Início de Operação, Chegada ao Ponto Inicial (Orbital), Ficha, Ponto Final e Encerramento
  await sql`ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS trip_id VARCHAR(64);`.catch(() => {});
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_reports_trip_id ON daily_reports(report_date, trip_id) WHERE trip_id IS NOT NULL;`.catch(() => {});
  await sql`ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS chegada_inicial_real VARCHAR(16);`.catch(() => {});
  await sql`ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS tolerancia_limite VARCHAR(16);`.catch(() => {});
  await sql`ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS encerramento_prog VARCHAR(16);`.catch(() => {});
  await sql`ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS encerramento_real VARCHAR(16);`.catch(() => {});
  await sql`ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS conformidade VARCHAR(64);`.catch(() => {});
  await sql`ALTER TABLE daily_reports ALTER COLUMN ponto_inicial TYPE TEXT;`.catch(() => {});
  await sql`ALTER TABLE daily_reports ALTER COLUMN ponto_final TYPE TEXT;`.catch(() => {});
  await sql`ALTER TABLE daily_reports ALTER COLUMN linha TYPE TEXT;`.catch(() => {});
  await sql`ALTER TABLE daily_reports ALTER COLUMN itinerario TYPE TEXT;`.catch(() => {});
  await sql`ALTER TABLE daily_reports ALTER COLUMN motorista TYPE TEXT;`.catch(() => {});

  // Tabela para auditoria e histórico de arquivos importados
  await sql`
    CREATE TABLE IF NOT EXISTS daily_report_imports (
      id SERIAL PRIMARY KEY,
      report_date DATE NOT NULL,
      file_name VARCHAR(255),
      file_size INTEGER DEFAULT 0,
      total_trips INTEGER DEFAULT 0,
      imported_by VARCHAR(128) DEFAULT 'Sistema CCO',
      source VARCHAR(64) DEFAULT 'Upload',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `.catch(() => {});
  await sql`CREATE INDEX IF NOT EXISTS idx_daily_imports_date ON daily_report_imports(report_date);`.catch(() => {});

  // Tabela para etiquetas/cliente/linha editados manualmente no Mapa (persistente entre usuários)
  await sql`
    CREATE TABLE IF NOT EXISTS vehicle_overrides (
      carro VARCHAR(32) PRIMARY KEY,
      cliente VARCHAR(64) DEFAULT '',
      linha TEXT DEFAULT '',
      motorista TEXT DEFAULT '',
      updated_by VARCHAR(128) DEFAULT 'CCO',
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `.catch(() => {});
  await sql`ALTER TABLE vehicle_overrides ADD COLUMN IF NOT EXISTS h_partida VARCHAR(16) DEFAULT '';`.catch(() => {});
  await sql`ALTER TABLE vehicle_overrides ADD COLUMN IF NOT EXISTS h_chegada VARCHAR(16) DEFAULT '';`.catch(() => {});
  await sql`ALTER TABLE vehicle_overrides ADD COLUMN IF NOT EXISTS ponto_inicial TEXT DEFAULT '';`.catch(() => {});
  await sql`ALTER TABLE vehicle_overrides ADD COLUMN IF NOT EXISTS ponto_final TEXT DEFAULT '';`.catch(() => {});

  // Tabela oficial de Horários Programados das Linhas (Partida Ponto Inicial -> Chegada Programada)
  await sql`
    CREATE TABLE IF NOT EXISTS route_schedules (
      id SERIAL PRIMARY KEY,
      schedule_key VARCHAR(160) UNIQUE NOT NULL,
      cliente VARCHAR(32) NOT NULL,
      linha TEXT NOT NULL,
      sentido VARCHAR(32) DEFAULT 'Ida',
      carro VARCHAR(32) DEFAULT '',
      ponto_inicial TEXT DEFAULT '',
      h_partida VARCHAR(16) NOT NULL,
      ponto_final TEXT DEFAULT '',
      h_chegada VARCHAR(16) DEFAULT '',
      tolerancia_min INTEGER DEFAULT 0,
      ativo BOOLEAN DEFAULT TRUE,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `.catch(() => {});
  await sql`ALTER TABLE route_schedules ALTER COLUMN h_chegada DROP NOT NULL;`.catch(() => {});
  await sql`ALTER TABLE route_schedules ADD COLUMN IF NOT EXISTS turno TEXT DEFAULT '';`.catch(() => {});
  await sql`ALTER TABLE route_schedules ADD COLUMN IF NOT EXISTS motorista TEXT DEFAULT '';`.catch(() => {});
  await sql`ALTER TABLE route_schedules ADD COLUMN IF NOT EXISTS mod_veic VARCHAR(16) DEFAULT '';`.catch(() => {});
  await sql`ALTER TABLE route_schedules ADD COLUMN IF NOT EXISTS entr_saida VARCHAR(8) DEFAULT 'E';`.catch(() => {});
  await sql`ALTER TABLE route_schedules ADD COLUMN IF NOT EXISTS ligar_ate_hor VARCHAR(16) DEFAULT '';`.catch(() => {});
  await sql`ALTER TABLE route_schedules ADD COLUMN IF NOT EXISTS observacao TEXT DEFAULT '';`.catch(() => {});
  await sql`CREATE INDEX IF NOT EXISTS idx_route_schedules_cliente ON route_schedules(cliente);`.catch(() => {});

  // Tabela oficial de Cadastro de Motoristas (Cittati / Auttran)
  await sql`
    CREATE TABLE IF NOT EXISTS drivers (
      codigo VARCHAR(32) PRIMARY KEY,
      nome TEXT NOT NULL,
      apelido TEXT DEFAULT '',
      cpf VARCHAR(32) DEFAULT '',
      rg VARCHAR(32) DEFAULT '',
      documento_obs TEXT DEFAULT '',
      habilitado INTEGER DEFAULT 1,
      avisa INTEGER DEFAULT 30,
      uid_atual VARCHAR(64) DEFAULT '',
      id_cartao VARCHAR(64) DEFAULT '',
      pin VARCHAR(32) DEFAULT '0',
      operadora VARCHAR(128) DEFAULT 'Santa Rita',
      empregador VARCHAR(128) DEFAULT 'Santa Rita',
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `.catch(() => {});
}

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const sql = getSql();
  if (!sql) {
    return res.status(500).json({ ok: false, error: 'DATABASE_URL não configurada' });
  }

  try {
    await ensureTable(sql);

    // ==================== GET: Consultar Relatório por Data ====================
    if (req.method === 'GET') {
      if (String(req.query?.type || '').trim() === 'schedules') {
        const scheduleRows = await sql`
          SELECT id, schedule_key, cliente, turno, linha, sentido, carro, motorista, mod_veic, entr_saida, ligar_ate_hor, ponto_inicial, h_partida, ponto_final, h_chegada, tolerancia_min, observacao, ativo, updated_at
          FROM route_schedules
          ORDER BY id ASC;
        `.catch(() => []);
        const notesRows = await sql`SELECT config_value FROM system_config WHERE config_key = 'scale_operational_notes' LIMIT 1`.catch(() => []);
        return res.status(200).json({
          ok: true,
          source: 'neon_postgresql',
          total: scheduleRows.length,
          schedules: scheduleRows,
          scaleNotes: notesRows?.[0]?.config_value || ''
        });
      }

      if (String(req.query?.type || '').trim() === 'drivers') {
        const driverRows = await sql`
          SELECT codigo, nome, apelido, cpf, rg, documento_obs, habilitado, avisa, uid_atual, id_cartao, pin, operadora, empregador, updated_at
          FROM drivers
          ORDER BY nome ASC;
        `.catch(() => []);
        return res.status(200).json({
          ok: true,
          source: 'neon_postgresql',
          total: driverRows.length,
          drivers: driverRows
        });
      }

      const today = new Date().toISOString().slice(0, 10);
      const dateParam = String(req.query?.date || req.query?.startDate || today).trim();
      const carroParam = req.query?.carro ? String(req.query.carro).trim() : null;

      let rows = [];
      if (carroParam) {
        rows = await sql`
          SELECT * FROM daily_reports
          WHERE report_date = ${dateParam}::DATE AND carro = ${carroParam}
          ORDER BY h_prog_inicio ASC, id ASC;
        `;
      } else {
        rows = await sql`
          SELECT * FROM daily_reports
          WHERE report_date = ${dateParam}::DATE
          ORDER BY h_prog_inicio ASC, id ASC;
        `;
      }

      const items = rows.map((r) => ({
        id: r.trip_id || r.id,
        tripId: r.trip_id || String(r.id),
        date: r.report_date ? r.report_date.toISOString().slice(0, 10) : dateParam,
        carro: r.carro,
        placa: r.placa,
        tipo: r.tipo,
        motorista: r.motorista,
        cliente: r.cliente,
        linha: r.linha,
        itinerario: r.itinerario,
        sentido: r.itinerario,
        garagemNome: r.garagem_nome,
        garagemSaidaProg: r.garagem_saida_prog,
        garagemSaidaReal: r.garagem_saida_real,
        transladoMin: r.translado_min,
        pontoInicial: r.ponto_inicial,
        pronto: r.chegada_inicial_real,
        hProgInicio: r.h_prog_inicio,
        hRealInicio: r.h_real_inicio,
        pontoFinal: r.ponto_final,
        hProgFim: r.h_prog_fim,
        hRealFim: r.h_real_fim,
        kmGaragem: Number(r.km_garagem || 0),
        kmViagem: Number(r.km_viagem || 0),
        kmTotal: Number(r.km_total || 0),
        km: Number(r.km_viagem || 0),
        tempoViagem: r.tempo_viagem,
        tempoTotal: r.tempo_total,
        tempo: r.tempo_viagem,
        status: r.status,
        chegadaInicialReal: r.chegada_inicial_real || r.h_real_inicio,
        toleranciaLimite: r.tolerancia_limite || '',
        encerramentoProg: r.encerramento_prog || r.h_prog_fim,
        encerramentoReal: r.encerramento_real || r.h_real_fim,
        hFinal: r.encerramento_real || r.h_real_fim,
        conformidade: r.conformidade || 'Pontual',
        obs: (r.raw_json && r.raw_json.obs) || '',
        updatedAt: r.updated_at
      }));

      const overrideRows = await sql`
        SELECT carro, cliente, linha, motorista, h_partida, h_chegada, ponto_inicial, ponto_final, updated_by, updated_at
        FROM vehicle_overrides
        ORDER BY carro ASC;
      `.catch(() => []);

      const vehicleOverrides = {};
      (overrideRows || []).forEach((ov) => {
        vehicleOverrides[String(ov.carro).trim()] = {
          carro: String(ov.carro).trim(),
          cliente: ov.cliente || '',
          linha: ov.linha || '',
          motorista: ov.motorista || '',
          hPartida: ov.h_partida || '',
          hChegada: ov.h_chegada || '',
          pontoInicial: ov.ponto_inicial || '',
          pontoFinal: ov.ponto_final || '',
          updatedBy: ov.updated_by || 'CCO',
          updatedAt: ov.updated_at
        };
      });

      const driverRows = await sql`
        SELECT codigo, nome, apelido, cpf, rg, documento_obs, habilitado, avisa, uid_atual, id_cartao, pin, operadora, empregador, updated_at
        FROM drivers
        ORDER BY nome ASC;
      `.catch(() => []);

      const scheduleRows = await sql`
        SELECT id, schedule_key, cliente, turno, linha, sentido, carro, motorista, mod_veic, entr_saida, ligar_ate_hor, ponto_inicial, h_partida, ponto_final, h_chegada, tolerancia_min, observacao, ativo, updated_at
        FROM route_schedules
        ORDER BY id ASC;
      `.catch(() => []);
      const notesRows = await sql`SELECT config_value FROM system_config WHERE config_key = 'scale_operational_notes' LIMIT 1`.catch(() => []);

      return res.status(200).json({
        ok: true,
        source: 'neon_postgresql',
        date: dateParam,
        total: items.length,
        items,
        vehicleOverrides,
        drivers: driverRows,
        routeSchedules: scheduleRows,
        scaleNotes: notesRows?.[0]?.config_value || ''
      });
    }

    // ==================== POST: Salvar / Upsert Relatório Diário ou Edições ====================
    if (req.method === 'POST') {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }

      const action = String(body?.action || '').trim();

      // Ação 1: Salvar ou limpar etiqueta/cliente/linha editada no Mapa (vehicle_overrides)
      if (action === 'save_override') {
        const carro = String(body?.carro || '').trim();
        if (!carro) {
          return res.status(400).json({ ok: false, error: 'Prefixo do veículo (carro) obrigatório' });
        }
        const clear = body?.clear === true;
        const cliente = String(body?.cliente || '').trim().toUpperCase();
        const linha = String(body?.linha || '').trim();
        const motorista = String(body?.motorista || '').trim();
        const hPartida = String(body?.hPartida || body?.h_partida || '').trim();
        const hChegada = String(body?.hChegada || body?.h_chegada || '').trim();
        const pontoInicial = String(body?.pontoInicial || body?.ponto_inicial || '').trim();
        const pontoFinal = String(body?.pontoFinal || body?.ponto_final || '').trim();
        const updatedBy = String(body?.updatedBy || 'CCO').trim();

        if (clear || (!cliente && !linha && !motorista && !hPartida && !hChegada)) {
          await sql`DELETE FROM vehicle_overrides WHERE carro = ${carro};`;
          return res.status(200).json({ ok: true, cleared: true, carro, source: 'neon_postgresql' });
        }

        await sql`
          INSERT INTO vehicle_overrides (carro, cliente, linha, motorista, h_partida, h_chegada, ponto_inicial, ponto_final, updated_by, updated_at)
          VALUES (${carro}, ${cliente}, ${linha}, ${motorista}, ${hPartida}, ${hChegada}, ${pontoInicial}, ${pontoFinal}, ${updatedBy}, NOW())
          ON CONFLICT (carro)
          DO UPDATE SET
            cliente = EXCLUDED.cliente,
            linha = EXCLUDED.linha,
            motorista = EXCLUDED.motorista,
            h_partida = EXCLUDED.h_partida,
            h_chegada = EXCLUDED.h_chegada,
            ponto_inicial = EXCLUDED.ponto_inicial,
            ponto_final = EXCLUDED.ponto_final,
            updated_by = EXCLUDED.updated_by,
            updated_at = NOW();
        `;

        return res.status(200).json({
          ok: true,
          source: 'neon_postgresql',
          override: { carro, cliente, linha, motorista, hPartida, hChegada, pontoInicial, pontoFinal, updatedBy }
        });
      }

      // Ação 1B: Cadastrar / Atualizar Horários Programados de Linhas (route_schedules)
      if (action === 'save_schedule' || action === 'upsert_schedules') {
        const list = Array.isArray(body?.schedules) ? body.schedules : (body?.schedule ? [body.schedule] : [body]);
        const valid = list.filter((s) => s && String(s.linha || '').trim() && String(s.h_partida || s.hPartida || '').trim());
        if (!valid.length) {
          return res.status(400).json({ ok: false, error: 'Linha e Horário Ponto Inicial obrigatórios' });
        }
        if (body?.replaceAll === true) {
          await sql`TRUNCATE TABLE route_schedules RESTART IDENTITY;`.catch(() => {});
        }
        if (body?.scaleNotes !== undefined) {
          await sql`
            INSERT INTO system_config (config_key, config_value, updated_at)
            VALUES ('scale_operational_notes', ${String(body.scaleNotes)}, NOW())
            ON CONFLICT (config_key)
            DO UPDATE SET config_value = EXCLUDED.config_value, updated_at = NOW();
          `.catch(() => {});
        }
        let savedSchedules = 0;
        for (const s of valid) {
          const cliente = String(s.cliente || 'HSV').trim().toUpperCase();
          const turno = String(s.turno || '').trim();
          const linha = String(s.linha).trim();
          const entrSaida = String(s.entr_saida || s.entrSaida || '').trim().toUpperCase();
          const sentido = String(s.sentido || (entrSaida === 'S' || linha.toUpperCase().includes('VOLTA') ? 'Volta' : 'Ida')).trim();
          const carro = String(s.carro || '').trim();
          const motorista = String(s.motorista || '').trim();
          const modVeic = String(s.mod_veic || s.modVeic || '').trim().toUpperCase();
          const ligarAteHor = String(s.ligar_ate_hor || s.ligarAteHor || '').trim().slice(0, 10);
          const pontoInicial = String(s.ponto_inicial || s.pontoInicial || '').trim();
          const hPartida = String(s.h_partida || s.hPartida || '').trim().slice(0, 5);
          const pontoFinal = String(s.ponto_final || s.pontoFinal || '').trim();
          const hChegada = String(s.h_chegada || s.hChegada || '').trim().slice(0, 5);
          const toleranciaMin = Number(s.tolerancia_min ?? s.toleranciaMin ?? 0);
          const observacao = String(s.observacao || '').trim();
          const ativo = s.ativo !== false;
          const scheduleKey = String(
            s.schedule_key ||
            s.scheduleKey ||
            `${cliente}__${turno.replace(/\s+/g, '_')}__${carro}__${linha.toUpperCase().replace(/\s+/g, '_')}__${entrSaida}__${hPartida}`
          ).slice(0, 160);

          await sql`
            INSERT INTO route_schedules (
              schedule_key, cliente, turno, linha, sentido, carro, motorista, mod_veic, entr_saida, ligar_ate_hor,
              ponto_inicial, h_partida, ponto_final, h_chegada, tolerancia_min, observacao, ativo, updated_at
            ) VALUES (
              ${scheduleKey}, ${cliente}, ${turno}, ${linha}, ${sentido}, ${carro}, ${motorista}, ${modVeic}, ${entrSaida}, ${ligarAteHor},
              ${pontoInicial}, ${hPartida}, ${pontoFinal}, ${hChegada}, ${toleranciaMin}, ${observacao}, ${ativo}, NOW()
            )
            ON CONFLICT (schedule_key)
            DO UPDATE SET
              cliente = EXCLUDED.cliente,
              turno = EXCLUDED.turno,
              linha = EXCLUDED.linha,
              sentido = EXCLUDED.sentido,
              carro = EXCLUDED.carro,
              motorista = EXCLUDED.motorista,
              mod_veic = EXCLUDED.mod_veic,
              entr_saida = EXCLUDED.entr_saida,
              ligar_ate_hor = EXCLUDED.ligar_ate_hor,
              ponto_inicial = EXCLUDED.ponto_inicial,
              h_partida = EXCLUDED.h_partida,
              ponto_final = EXCLUDED.ponto_final,
              h_chegada = EXCLUDED.h_chegada,
              tolerancia_min = EXCLUDED.tolerancia_min,
              observacao = EXCLUDED.observacao,
              ativo = EXCLUDED.ativo,
              updated_at = NOW();
          `;
          savedSchedules++;
        }
        return res.status(200).json({ ok: true, source: 'neon_postgresql', savedCount: savedSchedules });
      }

      if (action === 'verify_admin_password') {
        const pwd = String(body?.password || '');
        const rows = await sql`SELECT config_value FROM system_config WHERE config_key = 'admin_tabs_password' LIMIT 1`.catch(() => []);
        const expected = rows?.[0]?.config_value || 'Carro697884//@';
        return res.status(200).json({ ok: true, valid: pwd === expected });
      }

      if (action === 'clear_all_overrides') {
        await sql`TRUNCATE TABLE vehicle_overrides;`;
        return res.status(200).json({ ok: true, cleared: true });
      }

      if (action === 'delete_schedule') {
        const scheduleKey = String(body?.schedule_key || body?.scheduleKey || '').trim();
        const id = Number(body?.id || 0);
        if (scheduleKey) {
          await sql`DELETE FROM route_schedules WHERE schedule_key = ${scheduleKey};`;
        } else if (id > 0) {
          await sql`DELETE FROM route_schedules WHERE id = ${id};`;
        } else {
          return res.status(400).json({ ok: false, error: 'schedule_key ou id obrigatório' });
        }
        return res.status(200).json({ ok: true, deleted: true });
      }

      // Ação 1C: Trocar Prefixo do Carro na Escala / Operação (transfere etiqueta, horários e viagens pendentes)
      if (action === 'swap_vehicle_scale') {
        const fromCarro = String(body?.fromCarro || '').trim();
        const toCarro = String(body?.toCarro || '').trim();
        const targetDate = String(body?.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
        if (!fromCarro || !toCarro || fromCarro === toCarro) {
          return res.status(400).json({ ok: false, error: 'Informe prefixos de origem e destino diferentes' });
        }

        const cliente = String(body?.cliente || '').trim().toUpperCase();
        const linha = String(body?.linha || '').trim();
        const motorista = String(body?.motorista || '').trim();
        const hPartida = String(body?.hPartida || '').trim();
        const hChegada = String(body?.hChegada || '').trim();

        // 1. Transfere override manual para o novo carro e limpa o antigo
        await sql`DELETE FROM vehicle_overrides WHERE carro = ${fromCarro};`.catch(() => {});
        if (cliente || linha || motorista || hPartida || hChegada) {
          await sql`
            INSERT INTO vehicle_overrides (carro, cliente, linha, motorista, h_partida, h_chegada, updated_by, updated_at)
            VALUES (${toCarro}, ${cliente}, ${linha}, ${motorista}, ${hPartida}, ${hChegada}, 'Troca de Prefixo', NOW())
            ON CONFLICT (carro)
            DO UPDATE SET
              cliente = EXCLUDED.cliente,
              linha = EXCLUDED.linha,
              motorista = EXCLUDED.motorista,
              h_partida = EXCLUDED.h_partida,
              h_chegada = EXCLUDED.h_chegada,
              updated_by = EXCLUDED.updated_by,
              updated_at = NOW();
          `;
        }

        // 2. Atualiza viagens ativas/pendentes de hoje no Relatório Diário (sem alterar viagens já Terminadas)
        await sql`
          UPDATE daily_reports
          SET carro = ${toCarro},
              raw_json = jsonb_set(COALESCE(raw_json, '{}'::jsonb), '{carro}', to_jsonb(${toCarro}::text), true),
              updated_at = NOW()
          WHERE report_date = ${targetDate}::DATE
            AND carro = ${fromCarro}
            AND COALESCE(status, '') NOT IN ('Terminada', 'Finalizada', 'Concluída', 'Cancelada');
        `.catch(() => {});

        // 3. Atualiza também o carro padrão na Tabela de Horários
        await sql`
          UPDATE route_schedules
          SET carro = ${toCarro}, updated_at = NOW()
          WHERE carro = ${fromCarro};
        `.catch(() => {});

        return res.status(200).json({
          ok: true,
          source: 'neon_postgresql',
          fromCarro,
          toCarro,
          date: targetDate
        });
      }

      // Ação 2: Excluir uma viagem específica do relatório diário
      if (action === 'delete_trip') {
        const reportDate = String(body?.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
        const tripId = String(body?.tripId || body?.id || '').trim();
        if (!tripId) {
          return res.status(400).json({ ok: false, error: 'tripId obrigatório para exclusão' });
        }
        await sql`DELETE FROM daily_reports WHERE report_date = ${reportDate}::DATE AND trip_id = ${tripId};`;
        return res.status(200).json({ ok: true, deleted: true, date: reportDate, tripId });
      }

      // Ação 3: Cadastrar / Atualizar Motoristas (lote ou individual)
      if (action === 'upsert_drivers' || action === 'save_driver') {
        const list = Array.isArray(body?.drivers) ? body.drivers : (body?.driver ? [body.driver] : [body]);
        const valid = list.filter((d) => d && String(d.codigo || '').trim() && String(d.nome || '').trim());
        if (!valid.length) {
          return res.status(400).json({ ok: false, error: 'Código e Nome do motorista obrigatórios' });
        }
        let upserted = 0;
        for (const d of valid) {
          const codigo = String(d.codigo).trim();
          const nome = String(d.nome).trim();
          const apelido = String(d.apelido || nome).trim();
          const cpf = String(d.cpf || '').trim();
          const rg = String(d.rg || '').trim();
          const documentoObs = String(d.documento_obs || d.documentoObs || '').trim();
          const habilitado = Number(d.habilitado ?? 1);
          const avisa = Number(d.avisa ?? 30);
          const uidAtual = String(d.uid_atual || d.uid || '').trim();
          const idCartao = String(d.id_cartao || d.idCartao || '').trim();
          const pin = String(d.pin ?? '0').trim();
          const operadora = String(d.operadora || 'Santa Rita').trim();
          const empregador = String(d.empregador || 'Santa Rita').trim();

          await sql`
            INSERT INTO drivers (
              codigo, nome, apelido, cpf, rg, documento_obs, habilitado, avisa,
              uid_atual, id_cartao, pin, operadora, empregador, updated_at
            ) VALUES (
              ${codigo}, ${nome}, ${apelido}, ${cpf}, ${rg}, ${documentoObs}, ${habilitado}, ${avisa},
              ${uidAtual}, ${idCartao}, ${pin}, ${operadora}, ${empregador}, NOW()
            )
            ON CONFLICT (codigo)
            DO UPDATE SET
              nome = EXCLUDED.nome,
              apelido = EXCLUDED.apelido,
              cpf = EXCLUDED.cpf,
              rg = EXCLUDED.rg,
              documento_obs = EXCLUDED.documento_obs,
              habilitado = EXCLUDED.habilitado,
              avisa = EXCLUDED.avisa,
              uid_atual = EXCLUDED.uid_atual,
              id_cartao = EXCLUDED.id_cartao,
              pin = EXCLUDED.pin,
              operadora = EXCLUDED.operadora,
              empregador = EXCLUDED.empregador,
              updated_at = NOW();
          `;
          upserted++;
        }
        return res.status(200).json({ ok: true, source: 'neon_postgresql', savedCount: upserted });
      }

      // Ação 4: Excluir motorista por código
      if (action === 'delete_driver') {
        const codigo = String(body?.codigo || '').trim();
        if (!codigo) {
          return res.status(400).json({ ok: false, error: 'Código obrigatório para exclusão' });
        }
        await sql`DELETE FROM drivers WHERE codigo = ${codigo};`;
        return res.status(200).json({ ok: true, deleted: true, codigo });
      }

      const isSingleEdit = action === 'update_trip';
      const rawItems = Array.isArray(body?.items)
        ? body.items
        : body?.trip
        ? [body.trip]
        : body
        ? [body]
        : [];
      if (!rawItems.length) {
        return res.status(400).json({ ok: false, error: 'Nenhum item de relatório fornecido para gravação' });
      }

      const today = new Date().toISOString().slice(0, 10);
      let savedCount = 0;

      function safeNum(val, defaultVal = 0) {
        if (val === undefined || val === null || val === '') return defaultVal;
        if (typeof val === 'number') return isNaN(val) ? defaultVal : val;
        const cleaned = String(val).replace(',', '.').replace(/[^0-9.-]/g, '');
        const n = parseFloat(cleaned);
        return isNaN(n) ? defaultVal : n;
      }

      async function saveItem(item) {
        const reportDate = String(item.date || body?.date || today).slice(0, 10);
        const carro = String(item.carro || '').trim();
        const linha = String(item.linha || '').trim();
        if (!carro || !linha) return;

        const placa = String(item.placa || '');
        const tipo = String(item.tipo || '');
        const motorista = String(item.motorista || '');
        const cliente = String(item.cliente || '');
        const itinerario = String(item.itinerario || 'Ida');
        const garagemNome = String(item.garagemNome || 'Garagem SRT Cumbica (Dutra)');
        const garagemSaidaProg = String(item.garagemSaidaProg || '');
        const garagemSaidaReal = String(item.garagemSaidaReal || '');
        const transladoMin = String(item.transladoMin || '');
        const pontoInicial = String(item.pontoInicial || '');
        const hProgInicio = String(item.hProgInicio || '');
        const hRealInicio = String(item.hRealInicio || '');
        const pontoFinal = String(item.pontoFinal || '');
        const hProgFim = String(item.hProgFim || '');
        const hRealFim = String(item.hRealFim || '');
        const kmGaragem = safeNum(item.kmGaragem, 0);
        const kmViagem = safeNum(item.kmViagem || item.km, 0);
        const kmTotal = safeNum(item.kmTotal || (kmGaragem + kmViagem), 0);
        const tempoViagem = String(item.tempoViagem || item.tempo || '');
        const tempoTotal = String(item.tempoTotal || item.tempo || '');
        const status = String(item.status || 'Concluída');
        const chegadaInicialReal = String(item.chegadaInicialReal || item.orbital || item.hRealInicio || '');
        const toleranciaLimite = String(item.toleranciaLimite || item.tolerancia || '');
        const encerramentoProg = String(item.encerramentoProg || item.hProgFim || '');
        const encerramentoReal = String(item.encerramentoReal || item.hRealFim || '');
        const conformidade = String(item.conformidade || 'Pontual');
        let tripId = String(item.tripId || item.trip_id || (typeof item.id === 'string' || typeof item.id === 'number' ? item.id : '')).trim();
        // Identificador único estável por viagem: se não houver tripId de sistema, compõe chave única
        if (!tripId || tripId === '0') {
          tripId = `TRIP_${carro}_${linha.replace(/\s+/g, '_')}_${hProgInicio.replace(':', '')}`;
        }
        const rawJson = JSON.stringify(item);

        if (tripId && tripId !== '0') {
          await sql`
            INSERT INTO daily_reports (
              trip_id, report_date, carro, placa, tipo, motorista, cliente, linha, itinerario,
              garagem_nome, garagem_saida_prog, garagem_saida_real, translado_min,
              ponto_inicial, h_prog_inicio, h_real_inicio,
              ponto_final, h_prog_fim, h_real_fim,
              km_garagem, km_viagem, km_total, tempo_viagem, tempo_total,
              status, chegada_inicial_real, tolerancia_limite, encerramento_prog, encerramento_real, conformidade,
              raw_json, updated_at
            ) VALUES (
              ${tripId}, ${reportDate}::DATE, ${carro}, ${placa}, ${tipo}, ${motorista}, ${cliente}, ${linha}, ${itinerario},
              ${garagemNome}, ${garagemSaidaProg}, ${garagemSaidaReal}, ${transladoMin},
              ${pontoInicial}, ${hProgInicio}, ${hRealInicio},
              ${pontoFinal}, ${hProgFim}, ${hRealFim},
              ${kmGaragem}, ${kmViagem}, ${kmTotal}, ${tempoViagem}, ${tempoTotal},
              ${status}, ${chegadaInicialReal}, ${toleranciaLimite}, ${encerramentoProg}, ${encerramentoReal}, ${conformidade},
              ${rawJson}::JSONB, NOW()
            )
            ON CONFLICT (report_date, trip_id) WHERE trip_id IS NOT NULL
            DO UPDATE SET
              carro = EXCLUDED.carro,
              placa = EXCLUDED.placa,
              tipo = EXCLUDED.tipo,
              motorista = EXCLUDED.motorista,
              cliente = EXCLUDED.cliente,
              linha = EXCLUDED.linha,
              itinerario = EXCLUDED.itinerario,
              garagem_nome = EXCLUDED.garagem_nome,
              garagem_saida_prog = EXCLUDED.garagem_saida_prog,
              garagem_saida_real = EXCLUDED.garagem_saida_real,
              translado_min = EXCLUDED.translado_min,
              ponto_inicial = EXCLUDED.ponto_inicial,
              h_prog_inicio = EXCLUDED.h_prog_inicio,
              h_real_inicio = EXCLUDED.h_real_inicio,
              ponto_final = EXCLUDED.ponto_final,
              h_prog_fim = EXCLUDED.h_prog_fim,
              h_real_fim = EXCLUDED.h_real_fim,
              km_garagem = EXCLUDED.km_garagem,
              km_viagem = EXCLUDED.km_viagem,
              km_total = EXCLUDED.km_total,
              tempo_viagem = EXCLUDED.tempo_viagem,
              tempo_total = EXCLUDED.tempo_total,
              status = EXCLUDED.status,
              chegada_inicial_real = EXCLUDED.chegada_inicial_real,
              tolerancia_limite = EXCLUDED.tolerancia_limite,
              encerramento_prog = EXCLUDED.encerramento_prog,
              encerramento_real = EXCLUDED.encerramento_real,
              conformidade = EXCLUDED.conformidade,
              raw_json = EXCLUDED.raw_json,
              updated_at = NOW();
          `;
        } else {
          const updated = await sql`
            UPDATE daily_reports SET
              placa = ${placa}, tipo = ${tipo}, motorista = ${motorista}, cliente = ${cliente},
              itinerario = ${itinerario}, garagem_saida_real = ${garagemSaidaReal},
              h_real_inicio = ${hRealInicio}, h_real_fim = ${hRealFim}, encerramento_real = ${encerramentoReal},
              status = ${status}, conformidade = ${conformidade}, raw_json = ${rawJson}::JSONB, updated_at = NOW()
            WHERE report_date = ${reportDate}::DATE AND carro = ${carro} AND linha = ${linha} AND h_prog_inicio = ${hProgInicio};
          `;
          if (!updated || updated.count === 0) {
            await sql`
              INSERT INTO daily_reports (
                report_date, carro, placa, tipo, motorista, cliente, linha, itinerario,
                garagem_nome, garagem_saida_prog, garagem_saida_real, translado_min,
                ponto_inicial, h_prog_inicio, h_real_inicio,
                ponto_final, h_prog_fim, h_real_fim,
                km_garagem, km_viagem, km_total, tempo_viagem, tempo_total,
                status, chegada_inicial_real, tolerancia_limite, encerramento_prog, encerramento_real, conformidade,
                raw_json, updated_at
              ) VALUES (
                ${reportDate}::DATE, ${carro}, ${placa}, ${tipo}, ${motorista}, ${cliente}, ${linha}, ${itinerario},
                ${garagemNome}, ${garagemSaidaProg}, ${garagemSaidaReal}, ${transladoMin},
                ${pontoInicial}, ${hProgInicio}, ${hRealInicio},
                ${pontoFinal}, ${hProgFim}, ${hRealFim},
                ${kmGaragem}, ${kmViagem}, ${kmTotal}, ${tempoViagem}, ${tempoTotal},
                ${status}, ${chegadaInicialReal}, ${toleranciaLimite}, ${encerramentoProg}, ${encerramentoReal}, ${conformidade},
                ${rawJson}::JSONB, NOW()
              );
            `;
          }
        }
      }

      // Executa em lotes paralelos de 15 para resposta ultra-rápida (menos de 1 segundo)
      const chunkSize = 15;
      for (let i = 0; i < rawItems.length; i += chunkSize) {
        const chunk = rawItems.slice(i, i + chunkSize);
        await Promise.all(chunk.map((item) => saveItem(item).then(() => { savedCount++; })));
      }

      // Registra o evento de importação no histórico apenas em uploads em lote (não em edição individual)
      const targetDate = String(body?.date || rawItems[0]?.date || today).slice(0, 10);
      const fileName = String(body?.fileName || body?.filename || 'importacao_viagens').slice(0, 255);
      const fileSize = Number(body?.fileSize || 0);
      if (!isSingleEdit && !body?.skipImportLog) {
        await sql`
          INSERT INTO daily_report_imports (report_date, file_name, file_size, total_trips, imported_by, source)
          VALUES (${targetDate}::DATE, ${fileName}, ${fileSize}, ${savedCount}, 'CCO Santa Rita', 'Web Import')
        `.catch(() => {});
      }

      // Opcionalmente atualiza também a etiqueta do carro no mapa ao editar uma viagem
      if (isSingleEdit && body?.updateVehicleTag && rawItems[0]?.carro) {
        const t = rawItems[0];
        const ovCarro = String(t.carro).trim();
        const ovCliente = String(t.cliente || '').trim().toUpperCase();
        const ovLinha = String(t.linha || t.itinerario || '').trim();
        const ovMotorista = String(t.motorista || '').trim();
        if (ovCarro && ovCarro !== '[VAGO]') {
          await sql`
            INSERT INTO vehicle_overrides (carro, cliente, linha, motorista, updated_by, updated_at)
            VALUES (${ovCarro}, ${ovCliente}, ${ovLinha}, ${ovMotorista}, 'Edição Relatório', NOW())
            ON CONFLICT (carro)
            DO UPDATE SET
              cliente = EXCLUDED.cliente,
              linha = EXCLUDED.linha,
              motorista = EXCLUDED.motorista,
              updated_by = EXCLUDED.updated_by,
              updated_at = NOW();
          `.catch(() => {});
        }
      }

      return res.status(200).json({
        ok: true,
        source: 'neon_postgresql',
        message: isSingleEdit
          ? 'Viagem atualizada no Neon PostgreSQL'
          : `${savedCount} viagens do relatório diário salvas no Neon PostgreSQL`,
        savedCount,
        date: targetDate,
        fileName
      });
    }

    return res.status(405).json({ ok: false, error: 'Método não permitido' });
  } catch (error) {
    console.error('Erro no handler daily-report:', error);
    return res.status(500).json({
      ok: false,
      error: error.message || 'Erro ao comunicar com Neon PostgreSQL'
    });
  }
};
