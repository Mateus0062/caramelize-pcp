import { div, mul, soma, sub } from "./decimal";
import type {
  FormaComDetalhes,
  OrdemProducao,
  Pedido,
  PedidoComDetalhes,
  PedidoItem,
  ReceitaComDetalhes,
  StatusPedido,
} from "./types";

/**
 * Regras puras do módulo de Pedidos (sem banco): totais, situação dos itens
 * em relação às ordens de produção e agrupamento de itens em ordens.
 */

export const STATUS_PEDIDO_LABEL: Record<StatusPedido, string> = {
  ABERTO: "Aberto",
  EM_PRODUCAO: "Em produção",
  PRONTO: "Pronto",
  ENTREGUE: "Entregue",
  CANCELADO: "Cancelado",
};

export const STATUS_PEDIDO: StatusPedido[] = ["ABERTO", "EM_PRODUCAO", "PRONTO", "ENTREGUE", "CANCELADO"];

/** Pedidos que ainda podem mandar itens para a produção. */
export function pedidoAceitaProducao(status: StatusPedido): boolean {
  return status === "ABERTO" || status === "EM_PRODUCAO";
}

/** Pedido que ainda vai ser entregue (entra nas contagens de "a fazer"). */
export function pedidoPendente(status: StatusPedido): boolean {
  return status !== "ENTREGUE" && status !== "CANCELADO";
}

export function enriquecerPedidos(
  pedidos: Pedido[],
  itens: PedidoItem[],
  receitas: Array<Pick<ReceitaComDetalhes, "id" | "nome">>,
  formas: Array<Pick<FormaComDetalhes, "id" | "nome" | "volumeMl">>,
  ordens: Array<Pick<OrdemProducao, "id" | "status">>,
): PedidoComDetalhes[] {
  const receitaMap = new Map(receitas.map((r) => [r.id, r]));
  const formaMap = new Map(formas.map((f) => [f.id, f]));
  const ordemMap = new Map(ordens.map((o) => [o.id, o]));
  const itensPorPedido = new Map<number, PedidoItem[]>();
  for (const it of itens) {
    const lista = itensPorPedido.get(it.pedidoId) ?? [];
    lista.push(it);
    itensPorPedido.set(it.pedidoId, lista);
  }

  return [...pedidos]
    .sort(
      (a, b) =>
        new Date(a.dataEntrega).getTime() - new Date(b.dataEntrega).getTime() || a.id - b.id,
    )
    .map((p) => {
      const itensDet = (itensPorPedido.get(p.id) ?? [])
        .sort((a, b) => a.id - b.id)
        .map((it) => {
          const ordem = it.ordemProducaoId != null ? ordemMap.get(it.ordemProducaoId) : undefined;
          const ordemStatus = ordem?.status ?? null;
          const forma = formaMap.get(it.formaId);
          return {
            ...it,
            receitaNome: receitaMap.get(it.receitaId)?.nome ?? `Receita #${it.receitaId}`,
            formaNome: forma?.nome ?? `Forma #${it.formaId}`,
            volumeMl: forma?.volumeMl ?? 0,
            subtotal: mul(it.precoUnitario, it.quantidade, 2),
            ordemStatus,
            aguardandoOrdem: ordemStatus == null || ordemStatus === "CANCELADA",
          };
        });
      const valorTotal = soma(itensDet.map((i) => i.subtotal), 2);
      return {
        ...p,
        itens: itensDet,
        valorTotal,
        saldoReceber: Math.max(0, sub(valorTotal, p.valorPago, 2)),
        totalUnidades: itensDet.reduce((acc, i) => acc + i.quantidade, 0),
        itensTravados: itensDet.some((i) => !i.aguardandoOrdem),
      };
    });
}

export interface GrupoProducao {
  receitaId: number;
  formaId: number;
  receitaNome: string;
  formaNome: string;
  quantidade: number;
  valorTotal: number;
  /** Preço médio dos itens agrupados (null se todos sem preço). */
  precoMedioUnitario: number | null;
  itemIds: number[];
  pedidoIds: number[];
  /** Entrega mais cedo entre os pedidos do grupo. */
  primeiraEntrega: string;
}

/**
 * Soma os itens ainda sem ordem dos pedidos escolhidos, por receita + forma:
 * cada grupo vira uma ordem de produção.
 */
export function agruparItensParaProducao(
  pedidos: PedidoComDetalhes[],
  pedidoIds: number[],
): GrupoProducao[] {
  const escolhidos = new Set(pedidoIds);
  const grupos = new Map<string, GrupoProducao>();
  for (const p of pedidos) {
    if (!escolhidos.has(p.id) || !pedidoAceitaProducao(p.status)) continue;
    for (const it of p.itens) {
      if (!it.aguardandoOrdem) continue;
      const chave = `${it.receitaId}:${it.formaId}`;
      const g = grupos.get(chave) ?? {
        receitaId: it.receitaId,
        formaId: it.formaId,
        receitaNome: it.receitaNome,
        formaNome: it.formaNome,
        quantidade: 0,
        valorTotal: 0,
        precoMedioUnitario: null,
        itemIds: [],
        pedidoIds: [],
        primeiraEntrega: p.dataEntrega,
      };
      g.quantidade += it.quantidade;
      g.valorTotal = soma([g.valorTotal, it.subtotal], 2);
      g.itemIds.push(it.id);
      if (!g.pedidoIds.includes(p.id)) g.pedidoIds.push(p.id);
      if (new Date(p.dataEntrega) < new Date(g.primeiraEntrega)) g.primeiraEntrega = p.dataEntrega;
      grupos.set(chave, g);
    }
  }
  return [...grupos.values()].map((g) => ({
    ...g,
    precoMedioUnitario: g.valorTotal > 0 ? div(g.valorTotal, g.quantidade, 2) : null,
  }));
}

/**
 * Sugestão simples de data de produção: um dia antes da primeira entrega
 * (o pudim precisa de geladeira), mas nunca antes de hoje.
 * Datas no formato AAAA-MM-DD.
 */
export function sugerirDataProducao(primeiraEntregaISO: string, hoje: string): string {
  const entrega = new Date(`${primeiraEntregaISO.slice(0, 10)}T12:00:00.000Z`);
  entrega.setUTCDate(entrega.getUTCDate() - 1);
  const sugerida = entrega.toISOString().slice(0, 10);
  return sugerida < hoje ? hoje : sugerida;
}
