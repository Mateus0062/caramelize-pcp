/** Limites de validação alinhados às colunas do banco (supabase/migrations/0001_esquema_inicial.sql). */
export const MAX_QUANTIDADE = 999_999_999; // DECIMAL(12, 3)
export const MAX_VALOR = 99_999_999; // DECIMAL(12, 4)
export const MAX_UNIDADES = 1_000_000; // unidades por ordem de produção
export const MAX_ITENS_RECEITA = 100;
export const MAX_ITENS_PEDIDO = 50;
export const MAX_PEDIDOS_POR_GERACAO = 500;
