-- ============================================================================
-- 0006 — Planejamento de capacidade + registro da produção real
-- - capacidade_forma: quanto cabe no forno/geladeira e quanto tempo leva, por forma;
-- - config_planejamento: jornada de trabalho (linha única);
-- - ordem_producao ganha o que aconteceu de verdade (início, tempo real de
--   forno e perdas) — a base que um futuro modelo de machine learning usará.
-- ============================================================================

CREATE TABLE IF NOT EXISTS capacidade_forma (
    forma_id INTEGER PRIMARY KEY,
    capacidade_forno INTEGER NOT NULL CHECK (capacidade_forno > 0),
    tempo_forno_min INTEGER NOT NULL CHECK (tempo_forno_min > 0),
    capacidade_geladeira INTEGER NOT NULL CHECK (capacidade_geladeira > 0),
    tempo_geladeira_h DECIMAL(5, 1) NOT NULL CHECK (tempo_geladeira_h >= 0),
    validade_dias INTEGER NOT NULL CHECK (validade_dias > 0),
    data_atualizacao TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_capacidade_forma FOREIGN KEY (forma_id) REFERENCES forma (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS config_planejamento (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    horas_trabalho_dia DECIMAL(4, 1) NOT NULL DEFAULT 8 CHECK (horas_trabalho_dia > 0 AND horas_trabalho_dia <= 24),
    minutos_extra_fornada INTEGER NOT NULL DEFAULT 15 CHECK (minutos_extra_fornada >= 0),
    -- Dias da semana de folga, separados por vírgula (0 = domingo … 6 = sábado).
    dias_folga VARCHAR(20) NOT NULL DEFAULT '',
    data_atualizacao TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO config_planejamento (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE ordem_producao ADD COLUMN IF NOT EXISTS data_inicio TIMESTAMPTZ;
ALTER TABLE ordem_producao ADD COLUMN IF NOT EXISTS tempo_forno_real_min INTEGER CHECK (tempo_forno_real_min > 0);
ALTER TABLE ordem_producao ADD COLUMN IF NOT EXISTS quantidade_perdida INTEGER CHECK (quantidade_perdida >= 0);

-- Mesmo fechamento da Data API do Supabase feito na 0004.
ALTER TABLE capacidade_forma ENABLE ROW LEVEL SECURITY;
ALTER TABLE config_planejamento ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON capacidade_forma, config_planejamento FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON capacidade_forma, config_planejamento FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'caramelize_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON capacidade_forma, config_planejamento TO caramelize_app;
    CREATE POLICY caramelize_app_all ON capacidade_forma    TO caramelize_app USING (true) WITH CHECK (true);
    CREATE POLICY caramelize_app_all ON config_planejamento TO caramelize_app USING (true) WITH CHECK (true);
  END IF;
END $$;
