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
