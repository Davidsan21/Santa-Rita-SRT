-- ==============================================================================
-- SCHEMA OFICIAL NEON POSTGRESQL — SANTA RITA TURISMO (SRT OPSMAP)
-- ==============================================================================

-- 1. Tabela de Histórico de Telemetria
CREATE TABLE IF NOT EXISTS telemetry_history (
    id BIGSERIAL PRIMARY KEY,
    carro VARCHAR(20) NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    speed INT DEFAULT 0,
    ignicao INT DEFAULT 0,
    odometro INT DEFAULT 0,
    recorded_at TIMESTAMPTZ DEFAULT NOW(),
    date_iso DATE DEFAULT CURRENT_DATE
);

CREATE INDEX IF NOT EXISTS idx_telemetry_carro_date ON telemetry_history(carro, date_iso);
CREATE INDEX IF NOT EXISTS idx_telemetry_recorded ON telemetry_history(recorded_at DESC);

-- 2. Tabela de Registro de Viagens e Sessões
CREATE TABLE IF NOT EXISTS vehicle_sessions (
    id BIGSERIAL PRIMARY KEY,
    carro VARCHAR(20) NOT NULL,
    cliente VARCHAR(50),
    linha VARCHAR(100),
    motorista VARCHAR(100),
    started_at TIMESTAMPTZ DEFAULT NOW(),
    ended_at TIMESTAMPTZ,
    km_total NUMERIC(10, 2) DEFAULT 0
);

-- 2.1 Tabela de Relatórios Diários de Operação (Cittati Auttran / Viagens do Dia)
CREATE TABLE IF NOT EXISTS daily_reports (
    id SERIAL PRIMARY KEY,
    trip_id VARCHAR(64),
    report_date DATE NOT NULL,
    carro VARCHAR(32) NOT NULL,
    placa VARCHAR(32),
    tipo VARCHAR(64),
    motorista VARCHAR(128),
    cliente VARCHAR(32),
    linha VARCHAR(255),
    itinerario VARCHAR(128),
    garagem_nome VARCHAR(128) DEFAULT 'Garagem SRT Cumbica (Dutra)',
    garagem_saida_prog VARCHAR(16),
    garagem_saida_real VARCHAR(16),
    translado_min VARCHAR(32),
    ponto_inicial VARCHAR(255),
    chegada_inicial_real VARCHAR(16),
    tolerancia_limite VARCHAR(16),
    h_prog_inicio VARCHAR(16),
    h_real_inicio VARCHAR(16),
    ponto_final VARCHAR(255),
    h_prog_fim VARCHAR(16),
    h_real_fim VARCHAR(16),
    encerramento_prog VARCHAR(16),
    encerramento_real VARCHAR(16),
    km_garagem NUMERIC(8,2) DEFAULT 0,
    km_viagem NUMERIC(8,2) DEFAULT 0,
    km_total NUMERIC(8,2) DEFAULT 0,
    tempo_viagem VARCHAR(32),
    tempo_total VARCHAR(32),
    status VARCHAR(64),
    conformidade VARCHAR(64),
    raw_json JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_reports_unique_trip ON daily_reports(report_date, carro, linha, h_prog_inicio);
CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_reports_trip_id ON daily_reports(report_date, trip_id) WHERE trip_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_daily_reports_date ON daily_reports(report_date);
CREATE INDEX IF NOT EXISTS idx_daily_reports_carro ON daily_reports(carro);

-- 3. Tabela para configurações gerais do sistema
CREATE TABLE IF NOT EXISTS system_config (
    config_key VARCHAR(100) PRIMARY KEY,
    config_value TEXT NOT NULL,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Cadastro Oficial da Frota & Limites de Velocidade (26 Veículos Cittati / Auttran)
CREATE TABLE IF NOT EXISTS vehicle_speed_limits (
    carro VARCHAR(50) PRIMARY KEY,
    imei VARCHAR(50) NOT NULL,
    capacidade INT DEFAULT 0,
    max_speed INT DEFAULT 90,
    rain_max_speed INT DEFAULT 250,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Histórico de Mensagens Transmitidas aos Aparelhos de Bordo & Confirmação de Leitura [ENTER]
CREATE TABLE IF NOT EXISTS dispatched_messages (
    id SERIAL PRIMARY KEY,
    carro VARCHAR(50) NOT NULL,
    imei VARCHAR(50) NOT NULL,
    msg TEXT NOT NULL,
    alarme INT DEFAULT 1,
    speed INT DEFAULT 0,
    max_speed INT DEFAULT 90,
    trigger_type VARCHAR(50) DEFAULT 'MANUAL', -- 'EXCESSO_VELOCIDADE', 'MANUAL', 'AUTOMATICO'
    status VARCHAR(20) DEFAULT 'ENVIADA',       -- 'ENVIADA', 'LIDA'
    sent_by VARCHAR(100) DEFAULT 'David.santos',
    sent_at TIMESTAMPTZ DEFAULT NOW(),
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dispatched_carro ON dispatched_messages(carro, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_dispatched_status ON dispatched_messages(status);
