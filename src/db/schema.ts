import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import type { ArranjoForno, StatusOrdemProducao, StatusPedido, TipoMovimento } from "../lib/types";

/**
 * Tabelas do banco para o Drizzle ORM (consultas tipadas).
 *
 * A fonte da verdade da estrutura são as migrations em supabase/migrations/
 * (chaves estrangeiras, CHECKs, índices e RLS ficam lá). Ao mudar uma tabela,
 * crie uma nova migration e ajuste este arquivo junto.
 */

const dataHora = (coluna: string) => timestamp(coluna, { withTimezone: true, mode: "date" });
const decimal = (coluna: string, precision: number, scale: number) =>
  numeric(coluna, { precision, scale, mode: "number" });

export const categoria = pgTable("categoria", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  nome: varchar("nome", { length: 50 }).notNull(),
  dataAtualizacao: dataHora("data_atualizacao").defaultNow(),
});

export const insumo = pgTable("insumo", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  nome: varchar("nome", { length: 80 }).notNull(),
  unidadeMedida: varchar("unidade_medida", { length: 10 }).notNull(),
  estoqueMinimo: decimal("estoque_minimo", 12, 3).notNull().default(0),
  custoUnitario: decimal("custo_unitario", 12, 4).notNull().default(0),
  dataAtualizacao: dataHora("data_atualizacao").defaultNow(),
  categoriaId: integer("categoria_id").notNull(),
  ativo: boolean("ativo").notNull().default(true),
  precoEmbalagem: decimal("preco_embalagem", 12, 2),
  quantidadeEmbalagem: decimal("quantidade_embalagem", 12, 3),
});

export const movimentoEstoque = pgTable("movimento_estoque", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  quantidade: decimal("quantidade", 12, 3).notNull(),
  tipo: varchar("tipo", { length: 20 }).$type<TipoMovimento>().notNull(),
  custoUnitario: decimal("custo_unitario", 12, 4),
  dataMovimento: dataHora("data_movimento").defaultNow(),
  dataRegistro: dataHora("data_registro").defaultNow(),
  observacao: varchar("observacao", { length: 255 }),
  insumoId: integer("insumo_id").notNull(),
});

export const receita = pgTable("receita", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  nome: varchar("nome", { length: 100 }).notNull(),
  descricao: varchar("descricao", { length: 255 }),
  rendimentoMl: decimal("rendimento_ml", 12, 2).notNull(),
  margemLucro: decimal("margem_lucro", 5, 2).notNull().default(65),
  dataAtualizacao: dataHora("data_atualizacao").defaultNow(),
});

export const forma = pgTable("forma", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  nome: varchar("nome", { length: 80 }),
  volumeMl: decimal("volume_ml", 12, 2).notNull(),
  insumoId: integer("insumo_id").notNull().unique(),
});

export const receitaItem = pgTable("receita_item", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  receitaId: integer("receita_id").notNull(),
  insumoId: integer("insumo_id").notNull(),
  quantidade: decimal("quantidade", 12, 3).notNull(),
});

export const ordemProducao = pgTable("ordem_producao", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  receitaId: integer("receita_id").notNull(),
  formaId: integer("forma_id").notNull(),
  quantidadeUnidades: integer("quantidade_unidades").notNull(),
  status: varchar("status", { length: 20 }).$type<StatusOrdemProducao>().notNull().default("PLANEJADA"),
  custoTotalEstimado: decimal("custo_total_estimado", 12, 2).notNull().default(0),
  precoVendaUnitario: decimal("preco_venda_unitario", 12, 2),
  observacao: varchar("observacao", { length: 255 }),
  dataPrevista: dataHora("data_prevista").defaultNow(),
  dataCriacao: dataHora("data_criacao").defaultNow(),
  dataConclusao: dataHora("data_conclusao"),
  dataInicio: dataHora("data_inicio"),
  tempoFornoRealMin: integer("tempo_forno_real_min"),
  quantidadePerdida: integer("quantidade_perdida"),
});

export const capacidadeForma = pgTable("capacidade_forma", {
  formaId: integer("forma_id").primaryKey(),
  usaForno: boolean("usa_forno").notNull().default(true),
  capacidadeForno: integer("capacidade_forno"),
  tempoFornoMin: integer("tempo_forno_min"),
  capacidadeGeladeira: integer("capacidade_geladeira").notNull(),
  tempoGeladeiraH: decimal("tempo_geladeira_h", 5, 1).notNull(),
  validadeDias: integer("validade_dias").notNull(),
  dataAtualizacao: dataHora("data_atualizacao").defaultNow(),
});

export const configPlanejamento = pgTable("config_planejamento", {
  id: integer("id").primaryKey().default(1),
  horasTrabalhoDia: decimal("horas_trabalho_dia", 4, 1).notNull().default(8),
  minutosExtraFornada: integer("minutos_extra_fornada").notNull().default(15),
  diasFolga: varchar("dias_folga", { length: 20 }).notNull().default(""),
  arranjosForno: jsonb("arranjos_forno").$type<ArranjoForno[]>().notNull().default([]),
  dataAtualizacao: dataHora("data_atualizacao").defaultNow(),
});

export const pedido = pgTable("pedido", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  clienteNome: varchar("cliente_nome", { length: 100 }).notNull(),
  clienteTelefone: varchar("cliente_telefone", { length: 30 }),
  dataEntrega: dataHora("data_entrega").notNull(),
  status: varchar("status", { length: 20 }).$type<StatusPedido>().notNull().default("ABERTO"),
  valorPago: decimal("valor_pago", 12, 2).notNull().default(0),
  observacao: varchar("observacao", { length: 255 }),
  dataCriacao: dataHora("data_criacao").defaultNow(),
  dataAtualizacao: dataHora("data_atualizacao").defaultNow(),
});

export const pedidoItem = pgTable("pedido_item", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  pedidoId: integer("pedido_id").notNull(),
  receitaId: integer("receita_id").notNull(),
  formaId: integer("forma_id").notNull(),
  quantidade: integer("quantidade").notNull(),
  precoUnitario: decimal("preco_unitario", 12, 2).notNull().default(0),
  ordemProducaoId: integer("ordem_producao_id"),
});

export const usuario = pgTable("usuario", {
  id: integer("id").primaryKey().generatedAlwaysAsIdentity(),
  nome: varchar("nome", { length: 100 }).notNull(),
  email: varchar("email", { length: 120 }).notNull().unique(),
  senhaHash: varchar("senha_hash", { length: 255 }).notNull(),
  role: varchar("role", { length: 20 }).$type<"ADMIN" | "OPERADOR">().notNull().default("OPERADOR"),
  ativo: boolean("ativo").notNull().default(true),
  dataCriacao: dataHora("data_criacao").defaultNow(),
});
