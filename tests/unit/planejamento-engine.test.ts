import { describe, expect, it } from "vitest";
import {
  antecedenciaDias,
  demandasDosPedidos,
  planejarProducao,
  somarDias,
  type Demanda,
} from "@/lib/planejamento-engine";
import type { CapacidadeForma, ConfigPlanejamento, PedidoComDetalhes } from "@/lib/types";

const hoje = "2026-12-15"; // terça-feira

// Pudim médio: 6 por fornada, 60 min de forno, 30 cabem na geladeira, gela 8h, dura 4 dias.
const media: CapacidadeForma = {
  formaId: 2,
  capacidadeForno: 6,
  tempoFornoMin: 60,
  capacidadeGeladeira: 30,
  tempoGeladeiraH: 8,
  validadeDias: 4,
};
const mini: CapacidadeForma = {
  formaId: 1,
  capacidadeForno: 20,
  tempoFornoMin: 40,
  capacidadeGeladeira: 120,
  tempoGeladeiraH: 6,
  validadeDias: 4,
};

/** Para testes só do forno: geladeira que não limita. */
const geladeiraGrande: CapacidadeForma = { ...media, capacidadeGeladeira: 1000 };

// 8h por dia, sem tempo extra: cabem 8 fornadas de pudim médio por dia.
const config: ConfigPlanejamento = { horasTrabalhoDia: 8, minutosExtraFornada: 0, diasFolga: [] };

let seq = 0;
function demanda(unidades: number, entrega: string, extra: Partial<Demanda> = {}): Demanda {
  seq += 1;
  return {
    chave: `d${seq}`,
    pedidoId: seq,
    clienteNome: `Cliente ${seq}`,
    receitaId: 1,
    receitaNome: "Tradicional",
    formaId: 2,
    formaNome: "Médio",
    unidades,
    entrega,
    ...extra,
  };
}

const planejar = (demandas: Demanda[], cfg: Partial<ConfigPlanejamento> = {}, caps = [media, mini]) =>
  planejarProducao({ hoje, config: { ...config, ...cfg }, capacidades: caps, demandas });

describe("datas", () => {
  it("soma dias atravessando o mês e o ano", () => {
    expect(somarDias("2026-12-31", 1)).toBe("2027-01-01");
    expect(somarDias("2027-01-01", -1)).toBe("2026-12-31");
  });
  it("antecedência mínima é 1 dia, ou mais se a geladeira passa de 24h", () => {
    expect(antecedenciaDias(media)).toBe(1);
    expect(antecedenciaDias({ ...media, tempoGeladeiraH: 30 })).toBe(2);
  });
});

describe("planejarProducao", () => {
  it("produz na véspera da entrega, agrupando em fornadas", () => {
    const plano = planejar([demanda(10, "2026-12-24")]);
    expect(plano.viavel).toBe(true);
    expect(plano.dias).toHaveLength(1);
    expect(plano.dias[0].data).toBe("2026-12-23");
    expect(plano.dias[0].lotes[0]).toMatchObject({ unidades: 10, fornadas: 2, minutos: 120 });
    expect(plano.primeiroDia).toBe("2026-12-23");
  });

  it("junta pedidos da mesma receita + tamanho na mesma fornada", () => {
    const plano = planejar([demanda(3, "2026-12-24"), demanda(3, "2026-12-24")]);
    expect(plano.totalFornadas).toBe(1);
    expect(plano.dias[0].lotes[0].pedidos).toHaveLength(2);
  });

  it("receitas diferentes do mesmo tamanho NÃO dividem fornada", () => {
    const plano = planejar([demanda(3, "2026-12-24"), demanda(3, "2026-12-24", { receitaId: 2, receitaNome: "Doce de Leite" })]);
    expect(plano.totalFornadas).toBe(2);
  });

  it("quando o forno lota, antecipa o excedente para os dias anteriores", () => {
    // 60 médios = 10 fornadas; cabem 8 por dia → 48 no dia 23, 12 no dia 22.
    const plano = planejar([demanda(60, "2026-12-24")], {}, [geladeiraGrande]);
    expect(plano.viavel).toBe(true);
    expect(plano.dias.map((d) => [d.data, d.lotes[0].unidades])).toEqual([
      ["2026-12-22", 12],
      ["2026-12-23", 48],
    ]);
    expect(plano.diaMaisCheio?.data).toBe("2026-12-23");
  });

  it("a validade impede começar cedo demais: o que não cabe na janela é recusado", () => {
    // Validade 4 dias → só pode produzir de 20 a 23 = 4 dias × 48 = 192.
    const plano = planejar([demanda(200, "2026-12-24")], {}, [geladeiraGrande]);
    expect(plano.viavel).toBe(false);
    expect(plano.totalUnidades).toBe(192);
    expect(plano.naoAgendados[0]).toMatchObject({ unidades: 8, motivo: "FORNO" });
    expect(plano.primeiroDia).toBe("2026-12-20");
  });

  it("respeita a geladeira: pudins feitos antes ocupam espaço até a entrega", () => {
    // Geladeira de 30 médios; 40 pedidos no dia 24 → no máximo 30 podem estar gelando.
    const plano = planejar([demanda(40, "2026-12-24")]);
    expect(plano.totalUnidades).toBe(30);
    expect(plano.naoAgendados[0]).toMatchObject({ unidades: 10, motivo: "GELADEIRA" });
    expect(plano.picoGeladeira?.ocupacao).toBeCloseTo(1);
  });

  it("pudins já prontos (ocupação fixa) reduzem a geladeira disponível", () => {
    const plano = planejarProducao({
      hoje,
      config,
      capacidades: [media],
      demandas: [demanda(20, "2026-12-24")],
      ocupacaoFixa: [{ formaId: 2, unidades: 15, entrega: "2026-12-25" }],
    });
    expect(plano.totalUnidades).toBe(15);
    expect(plano.naoAgendados[0].unidades).toBe(5);
  });

  it("pula os dias de folga", () => {
    // 2026-12-20 é domingo (0).
    const plano = planejar([demanda(6, "2026-12-21")], { diasFolga: [0] });
    expect(plano.dias[0].data).toBe("2026-12-19");
  });

  it("entrega amanhã ainda dá (produz hoje); entrega hoje não dá mais tempo", () => {
    expect(planejar([demanda(6, somarDias(hoje, 1))]).dias[0].data).toBe(hoje);
    expect(planejar([demanda(6, hoje)]).naoAgendados[0].motivo).toBe("SEM_TEMPO");
    expect(planejar([demanda(6, "2026-12-01")]).naoAgendados[0].motivo).toBe("ENTREGA_PASSOU");
  });

  it("forma sem capacidade cadastrada é avisada", () => {
    const plano = planejar([demanda(6, "2026-12-24", { formaId: 99 })]);
    expect(plano.naoAgendados[0].motivo).toBe("SEM_CAPACIDADE");
  });

  it("se ajusta a um novo pedido: o novo pedido empurra produção para antes", () => {
    const base = [demanda(48, "2026-12-24")];
    const antes = planejar(base, {}, [geladeiraGrande]);
    expect(antes.primeiroDia).toBe("2026-12-23");
    const depois = planejar([...base, demanda(12, "2026-12-24", { simulada: true })], {}, [geladeiraGrande]);
    expect(depois.viavel).toBe(true);
    expect(depois.primeiroDia).toBe("2026-12-22");
  });

  it("um pedido simulado nunca tira espaço de pedidos já aceitos", () => {
    // Geladeira de 30: o pedido aceito (25) cabe; o simulado (10) só pode usar o que sobra (5).
    const aceito = demanda(25, "2026-12-24");
    const simulado = demanda(10, "2026-12-24", { simulada: true, chave: "zz-sim" });
    const plano = planejar([simulado, aceito]);
    expect(plano.naoAgendados).toHaveLength(1);
    expect(plano.naoAgendados[0]).toMatchObject({ simulada: true, unidades: 5 });
  });

  it("prioriza quem tem a janela mais apertada", () => {
    // Dia 23 tem 8 fornadas. Pedido A (entrega 24) só pode até dia 23; B (entrega 26) pode 22–25.
    const a = demanda(48, "2026-12-24");
    const b = demanda(48, "2026-12-26");
    const plano = planejar([a, b], {}, [geladeiraGrande]);
    expect(plano.viavel).toBe(true);
    const dia23 = plano.dias.find((d) => d.data === "2026-12-23")!;
    expect(dia23.lotes[0].pedidos.map((p) => p.chave)).toContain(a.chave);
  });
});

describe("demandasDosPedidos", () => {
  it("separa o que falta produzir do que já está pronto na geladeira", () => {
    const base = {
      clienteTelefone: null,
      valorPago: 0,
      observacao: null,
      dataCriacao: "",
      dataAtualizacao: "",
      valorTotal: 0,
      saldoReceber: 0,
      totalUnidades: 0,
      itensTravados: false,
    };
    const item = (id: number, ordemStatus: PedidoComDetalhes["itens"][number]["ordemStatus"]) => ({
      id,
      pedidoId: 1,
      receitaId: 1,
      formaId: 2,
      quantidade: 5,
      precoUnitario: 0,
      ordemProducaoId: ordemStatus ? 9 : null,
      receitaNome: "Tradicional",
      formaNome: "Médio",
      volumeMl: 500,
      subtotal: 0,
      ordemStatus,
      aguardandoOrdem: ordemStatus == null,
    });
    const pedidos: PedidoComDetalhes[] = [
      { ...base, id: 1, clienteNome: "Ana", dataEntrega: "2026-12-24T12:00:00.000Z", status: "EM_PRODUCAO", itens: [item(1, null), item(2, "CONCLUIDA"), item(3, "PLANEJADA")] },
      { ...base, id: 2, clienteNome: "Bia", dataEntrega: "2026-12-24T12:00:00.000Z", status: "ENTREGUE", itens: [item(4, null)] },
    ];
    const { demandas, ocupacaoFixa } = demandasDosPedidos(pedidos);
    expect(demandas.map((d) => d.chave)).toEqual(["item-1", "item-3"]);
    expect(ocupacaoFixa).toEqual([{ formaId: 2, unidades: 5, entrega: "2026-12-24" }]);
  });
});
