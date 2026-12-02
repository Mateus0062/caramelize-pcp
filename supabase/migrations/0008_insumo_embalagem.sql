-- ============================================================================
-- 0008 — Preço da embalagem do insumo
-- Guarda o preço pago e o tamanho da embalagem (ex.: R$ 6,90 na caixinha de
-- 395 g). O custo por unidade de medida (custo_unitario) continua sendo o
-- usado nos cálculos; quando a embalagem é informada, ele vem dela.
-- ============================================================================

ALTER TABLE insumo ADD COLUMN IF NOT EXISTS preco_embalagem DECIMAL(12, 2);
ALTER TABLE insumo ADD COLUMN IF NOT EXISTS quantidade_embalagem DECIMAL(12, 3);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_insumo_embalagem') THEN
    ALTER TABLE insumo ADD CONSTRAINT ck_insumo_embalagem CHECK (
      (preco_embalagem IS NULL AND quantidade_embalagem IS NULL)
      OR (preco_embalagem >= 0 AND quantidade_embalagem > 0)
    );
  END IF;
END $$;
