import { describe, expect, it } from "vitest";
import { agruparItensParaProducao, enriquecerPedidos, sugerirDataProducao } from "@/lib/pedidos-engine";
import type { Pedido, PedidoItem, StatusPedido } from "@/lib/types";

const receitas = [
  { id: 1, nome: "Pudim Tradicional" },
  { id: 2, nome: "Pudim de Doce de Leite" },
];
const formas = [
  { id: 10, nome: "Média", volumeMl: 500 },
  { id: 11, nome: "Mini", volumeMl: 120 },
];

function pedido(id: number, entrega: string, status: StatusPedido = "ABERTO", valorPago = 0): Pedido {
  return {
    id,
    clienteNome: `Cliente ${id}`,
    clienteTelefone: null,
    dataEntrega: `${entrega}T12:00:00.000Z`,
    status,
    valorPago,
    observacao: null,
    dataCriacao: "2026-12-01T12:00:00.000Z",
    dataAtualizacao: "2026-12-01T12:00:00.000Z",
  };
}

function item(id: number, pedidoId: number, receitaId: number, formaId: number, quantidade: number, preco: number, ordem: number | null = null): PedidoItem {
  return { id, pedidoId, receitaId, formaId, quantidade, precoUnitario: preco, ordemProducaoId: ordem };
}

describe("enriquecerPedidos", () => {
  it("calcula total, saldo a receber e ordena pela data de entrega", () => {
    const det = enriquecerPedidos(
      [pedido(1, "2026-12-24", "ABERTO", 50), pedido(2, "2026-12-20")],
      [item(1, 1, 1, 10, 2, 45.9), item(2, 1, 2, 11, 3, 12.5), item(3, 2, 1, 10, 1, 45.9)],
      receitas,
      formas,
      [],
    );
    expect(det.map((p) => p.id)).toEqual([2, 1]);
    const p1 = det.find((p) => p.id === 1)!;
    expect(p1.valorTotal).toBe(129.3); // 2×45,90 + 3×12,50
    expect(p1.saldoReceber).toBe(79.3);
    expect(p1.totalUnidades).toBe(5);
    expect(p1.itensTravados).toBe(false);
    expect(p1.itens[0].receitaNome).toBe("Pudim Tradicional");
  });

  it("saldo a receber nunca fica negativo quando pagaram a mais", () => {
    const [p] = enriquecerPedidos([pedido(1, "2026-12-24", "ABERTO", 100)], [item(1, 1, 1, 10, 1, 40)], receitas, formas, []);
    expect(p.saldoReceber).toBe(0);
  });

  it("item com ordem cancelada volta a aguardar ordem; com ordem ativa trava o pedido", () => {
    const [p] = enriquecerPedidos(
      [pedido(1, "2026-12-24", "EM_PRODUCAO")],
      [item(1, 1, 1, 10, 1, 40, 7), item(2, 1, 1, 11, 1, 10, 8)],
      receitas,
      formas,
      [
        { id: 7, status: "CANCELADA" },
        { id: 8, status: "PLANEJADA" },
      ],
    );
    expect(p.itens[0].aguardandoOrdem).toBe(true);
    expect(p.itens[1].aguardandoOrdem).toBe(false);
    expect(p.itensTravados).toBe(true);
  });
});

describe("agruparItensParaProducao", () => {
  const pedidos = enriquecerPedidos(
    [pedido(1, "2026-12-24"), pedido(2, "2026-12-22"), pedido(3, "2026-12-23", "ENTREGUE"), pedido(4, "2026-12-21")],
    [
      item(1, 1, 1, 10, 2, 45),
      item(2, 2, 1, 10, 3, 50),
      item(3, 2, 2, 11, 4, 12),
      item(4, 3, 1, 10, 9, 45), // pedido entregue: fica de fora
      item(5, 4, 1, 10, 5, 45, 99), // já tem ordem ativa: fica de fora
    ],
    receitas,
    formas,
    [{ id: 99, status: "EM_PRODUCAO" }],
  );

  it("soma por receita + forma só os itens sem ordem de pedidos abertos", () => {
    const grupos = agruparItensParaProducao(pedidos, [1, 2, 3, 4]);
    expect(grupos).toHaveLength(2);
    const tradicionalMedia = grupos.find((g) => g.receitaId === 1 && g.formaId === 10)!;
    expect(tradicionalMedia.quantidade).toBe(5);
    expect(tradicionalMedia.itemIds.sort()).toEqual([1, 2]);
    expect(tradicionalMedia.pedidoIds.sort()).toEqual([1, 2]);
    expect(tradicionalMedia.valorTotal).toBe(240);
    expect(tradicionalMedia.precoMedioUnitario).toBe(48);
    expect(tradicionalMedia.primeiraEntrega.slice(0, 10)).toBe("2026-12-22");
  });

  it("ignora pedidos que não foram escolhidos", () => {
    const grupos = agruparItensParaProducao(pedidos, [1]);
    expect(grupos).toHaveLength(1);
    expect(grupos[0].quantidade).toBe(2);
  });

  it("preço médio é nulo quando os itens não têm preço", () => {
    const semPreco = enriquecerPedidos([pedido(1, "2026-12-24")], [item(1, 1, 1, 10, 3, 0)], receitas, formas, []);
    expect(agruparItensParaProducao(semPreco, [1])[0].precoMedioUnitario).toBeNull();
  });
});

describe("sugerirDataProducao", () => {
  it("sugere a véspera da entrega", () => {
    expect(sugerirDataProducao("2026-12-24T12:00:00.000Z", "2026-12-01")).toBe("2026-12-23");
  });
  it("atravessa a virada do mês", () => {
    expect(sugerirDataProducao("2027-01-01T12:00:00.000Z", "2026-12-01")).toBe("2026-12-31");
  });
  it("nunca sugere uma data no passado", () => {
    expect(sugerirDataProducao("2026-12-01T12:00:00.000Z", "2026-12-01")).toBe("2026-12-01");
  });
});
