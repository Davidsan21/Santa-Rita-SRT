-- ==============================================================================
-- Schema Neon PostgreSQL para Santa Rita Turismo (Mapa SRT)
-- Execute este script no SQL Editor do Neon (https://console.neon.tech)
-- ==============================================================================

-- 1. Tabela de Histórico de Telemetria (Replay GPS)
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

-- Índices de alta performance para busca instantânea por carro e data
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

