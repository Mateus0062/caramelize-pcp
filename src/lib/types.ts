export type TipoMovimento =
  | "COMPRA"
  | "PRODUCAO"
  | "AJUSTE_ENTRADA"
  | "AJUSTE_SAIDA";

export type StatusOrdemProducao =
  | "PLANEJADA"
  | "EM_PRODUCAO"
  | "CONCLUIDA"
  | "CANCELADA";

export interface Categoria {
  id: number;
  nome: string;
  dataAtualizacao: string;
}

export interface Insumo {
  id: number;
  nome: string;
  unidadeMedida: string;
  estoqueMinimo: number;
  custoUnitario: number;
  dataAtualizacao: string;
  categoriaId: number;
  ativo: boolean;
  /** Preço pago na embalagem (ex.: 6,90) — opcional. */
  precoEmbalagem?: number | null;
  /** Quanto vem na embalagem, na unidade de medida (ex.: 395 g) — opcional. */
  quantidadeEmbalagem?: number | null;
}

export interface InsumoComDetalhes extends Insumo {
  categoriaNome: string;
  saldoAtual: number;
  abaixoMinimo: boolean;
  valorEmEstoque: number;
}

export interface MovimentoEstoque {
  id: number;
  quantidade: number;
  tipo: TipoMovimento;
  custoUnitario: number | null;
  dataMovimento: string;
  dataRegistro: string;
  observacao: string | null;
  insumoId: number;
}

export interface MovimentoComDetalhes extends MovimentoEstoque {
  insumoNome: string;
  unidadeMedida: string;
}

export interface Forma {
  id: number;
  nome: string;
  volumeMl: number;
  insumoId: number;
}

export interface FormaComDetalhes extends Forma {
  insumoNome: string;
  custoUnitario: number;
  saldoAtual: number;
}

export interface ReceitaItem {
  id: number;
  receitaId: number;
  insumoId: number;
  quantidade: number;
}

export interface ReceitaItemComDetalhes extends ReceitaItem {
  insumoNome: string;
  unidadeMedida: string;
  custoUnitario: number;
  custoSubtotal: number;
  saldoAtual: number;
}

export interface Receita {
  id: number;
  nome: string;
  descricao: string | null;
  rendimentoMl: number;
  margemLucro: number;
  dataAtualizacao: string;
}

export interface ReceitaComDetalhes extends Receita {
  itens: ReceitaItemComDetalhes[];
  custoTotal: number;
  custoPorMl: number;
  simulacaoFormas: Array<{
    formaId: number;
    formaNome: string;
    volumeMl: number;
    unidadesPorLote: number;
    custoMassaUnitario: number;
    custoFormaUnitario: number;
    custoTotalUnitario: number;
    precoSugeridoUnitario: number;
    lucroUnitario: number;
  }>;
}

export interface OrdemProducao {
  id: number;
  receitaId: number;
  formaId: number;
  quantidadeUnidades: number;
  status: StatusOrdemProducao;
  custoTotalEstimado: number;
  precoVendaUnitario: number | null;
  observacao: string | null;
  dataPrevista: string;
  dataCriacao: string;
  dataConclusao: string | null;
  /** Quando a ordem passou para "Em produção" (dado real, para aprendizado futuro). */
  dataInicio: string | null;
  /** Tempo real de forno por fornada, informado ao concluir. */
  tempoFornoRealMin: number | null;
  /** Pudins perdidos (rachados, não desenformaram…), informado ao concluir. */
  quantidadePerdida: number | null;
}

export interface ConfigPlanejamento {
  horasTrabalhoDia: number;
  minutosExtraFornada: number;
  /** Dias da semana sem produção (0 = domingo … 6 = sábado). */
  diasFolga: number[];
  /** Combinações de tamanhos que cabem juntas numa fornada (além de cada tamanho sozinho). */
  arranjosForno: ArranjoForno[];
}

/** Uma combinação que cabe no forno, no máximo de cada tamanho (ex.: 1 médio + 7 minis). */
export interface ArranjoForno {
  itens: Array<{ formaId: number; quantidade: number }>;
}

export interface CapacidadeForma {
  formaId: number;
  /** Falso para o que não assa (ex.: geladinho): só ocupa a geladeira. */
  usaForno: boolean;
  /** Unidades desta forma que cabem numa fornada, sozinha (null se não vai ao forno). */
  capacidadeForno: number | null;
  tempoFornoMin: number | null;
  /** Unidades desta forma que cabem na geladeira (se ela tivesse só esse tamanho). */
  capacidadeGeladeira: number;
  /** Tempo mínimo de geladeira antes de entregar. */
  tempoGeladeiraH: number;
  /** Máximo de dias entre produzir e entregar. */
  validadeDias: number;
}

export interface DadosPlanejamento {
  config: ConfigPlanejamento;
  capacidades: CapacidadeForma[];
}

export interface NecessidadeInsumo {
  insumoId: number;
  insumoNome: string;
  unidadeMedida: string;
  quantidadeNecessaria: number;
  saldoDisponivel: number;
  falta: number;
  custoUnitario: number;
  custoTotal: number;
  ehForma: boolean;
}

export interface OrdemProducaoComDetalhes extends OrdemProducao {
  receitaNome: string;
  formaNome: string;
  volumeTotalMl: number;
  fatorEscala: number;
  custoUnitario: number;
  necessidades: NecessidadeInsumo[];
  estoqueSuficiente: boolean;
}

export type StatusPedido =
  | "ABERTO"
  | "EM_PRODUCAO"
  | "PRONTO"
  | "ENTREGUE"
  | "CANCELADO";

export interface Pedido {
  id: number;
  clienteNome: string;
  clienteTelefone: string | null;
  /** Data de calendário da entrega (gravada ao meio-dia UTC). */
  dataEntrega: string;
  status: StatusPedido;
  valorPago: number;
  observacao: string | null;
  dataCriacao: string;
  dataAtualizacao: string;
}

export interface PedidoItem {
  id: number;
  pedidoId: number;
  receitaId: number;
  formaId: number;
  quantidade: number;
  precoUnitario: number;
  ordemProducaoId: number | null;
}

export interface PedidoItemComDetalhes extends PedidoItem {
  receitaNome: string;
  formaNome: string;
  volumeMl: number;
  subtotal: number;
  ordemStatus: StatusOrdemProducao | null;
  /** Item ainda sem ordem de produção ativa ou concluída (pode gerar ordem). */
  aguardandoOrdem: boolean;
}

export interface PedidoComDetalhes extends Pedido {
  itens: PedidoItemComDetalhes[];
  valorTotal: number;
  saldoReceber: number;
  totalUnidades: number;
  /** Algum item já está ligado a uma ordem não cancelada: os itens não podem mais ser editados. */
  itensTravados: boolean;
}

export interface DashboardResumo {
  storageMode: "supabase" | "local";
  totalInsumosAtivos: number;
  insumosAbaixoMinimo: number;
  valorTotalEstoque: number;
  totalReceitas: number;
  totalFormas: number;
  ordensPlanejadas: number;
  ordensEmProducao: number;
  ordensConcluidas: number;
  unidadesProduzidas: number;
  alertasEstoque: InsumoComDetalhes[];
  ultimosMovimentos: MovimentoComDetalhes[];
  ordensRecentes: OrdemProducaoComDetalhes[];
}
