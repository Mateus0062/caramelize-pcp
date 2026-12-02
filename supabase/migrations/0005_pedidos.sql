-- ============================================================================
-- 0005 — Pedidos de clientes
-- Cada pedido tem cliente, data de entrega, pagamento (valor pago / sinal) e
-- itens (receita + forma + quantidade + preço). Os itens podem ser ligados à
-- ordem de produção que os atende (gerada a partir dos pedidos).
-- ============================================================================

CREATE TABLE IF NOT EXISTS pedido (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cliente_nome VARCHAR(100) NOT NULL,
    cliente_telefone VARCHAR(30),
    data_entrega TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ABERTO'
        CHECK (status IN ('ABERTO', 'EM_PRODUCAO', 'PRONTO', 'ENTREGUE', 'CANCELADO')),
    valor_pago DECIMAL(12, 2) NOT NULL DEFAULT 0 CHECK (valor_pago >= 0),
    observacao VARCHAR(255),
    data_criacao TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    data_atualizacao TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS pedido_item (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pedido_id INTEGER NOT NULL,
    receita_id INTEGER NOT NULL,
    forma_id INTEGER NOT NULL,
    quantidade INTEGER NOT NULL CHECK (quantidade > 0),
    preco_unitario DECIMAL(12, 2) NOT NULL DEFAULT 0 CHECK (preco_unitario >= 0),
    ordem_producao_id INTEGER,
    CONSTRAINT fk_pedido_item_pedido FOREIGN KEY (pedido_id) REFERENCES pedido (id) ON DELETE CASCADE,
    CONSTRAINT fk_pedido_item_receita FOREIGN KEY (receita_id) REFERENCES receita (id),
    CONSTRAINT fk_pedido_item_forma FOREIGN KEY (forma_id) REFERENCES forma (id),
    CONSTRAINT fk_pedido_item_ordem FOREIGN KEY (ordem_producao_id) REFERENCES ordem_producao (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_pedido_entrega ON pedido (data_entrega);
CREATE INDEX IF NOT EXISTS idx_pedido_item_pedido ON pedido_item (pedido_id);
CREATE INDEX IF NOT EXISTS idx_pedido_item_receita ON pedido_item (receita_id);
CREATE INDEX IF NOT EXISTS idx_pedido_item_forma ON pedido_item (forma_id);
CREATE INDEX IF NOT EXISTS idx_pedido_item_ordem ON pedido_item (ordem_producao_id);

-- Mesmo fechamento da Data API do Supabase feito na 0004.
ALTER TABLE pedido ENABLE ROW LEVEL SECURITY;
ALTER TABLE pedido_item ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON pedido, pedido_item FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON pedido, pedido_item FROM authenticated;
  END IF;
  -- Se o papel mínimo da aplicação já existe (supabase/papel-aplicacao.sql),
  -- dá a ele acesso às tabelas novas.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'caramelize_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON pedido, pedido_item TO caramelize_app;
    CREATE POLICY caramelize_app_all ON pedido      TO caramelize_app USING (true) WITH CHECK (true);
    CREATE POLICY caramelize_app_all ON pedido_item TO caramelize_app USING (true) WITH CHECK (true);
  END IF;
END $$;
