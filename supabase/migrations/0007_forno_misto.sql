-- ============================================================================
-- 0007 — Forno com fornadas mistas
-- - Formas que não vão ao forno (ex.: geladinho): só ocupam a geladeira;
-- - Combinações de tamanhos que cabem juntas numa fornada (ex.: 1 médio +
--   7 minis), guardadas na configuração. A fornada leva o tempo do maior item.
-- ============================================================================

ALTER TABLE capacidade_forma ADD COLUMN IF NOT EXISTS usa_forno BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE capacidade_forma ALTER COLUMN capacidade_forno DROP NOT NULL;
ALTER TABLE capacidade_forma ALTER COLUMN tempo_forno_min DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_capacidade_forma_forno') THEN
    ALTER TABLE capacidade_forma ADD CONSTRAINT ck_capacidade_forma_forno
      CHECK (NOT usa_forno OR (capacidade_forno IS NOT NULL AND tempo_forno_min IS NOT NULL));
  END IF;
END $$;

-- Lista de combinações: [{"itens": [{"formaId": 2, "quantidade": 1}, {"formaId": 1, "quantidade": 7}]}, ...]
ALTER TABLE config_planejamento ADD COLUMN IF NOT EXISTS arranjos_forno JSONB NOT NULL DEFAULT '[]'::jsonb;
