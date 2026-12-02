import { describe, expect, it } from "vitest";
import {
  agruparEmPedidos,
  clienteDoNome,
  interpretarLinha,
  quantidadeDoNome,
} from "../../scripts/lib/planilha-vendas.mjs";

const linha = (extra: Record<string, unknown>) => ({
  mes: 7,
  aba: "Agosto",
  linha: 12,
  nome: "1x Pudim Ana",
  dataBruta: "46236", // 2026-08-02
  categoria: "Pudim Medio",
  valor: 27,
  ...extra,
});

describe("planilha de vendas", () => {
  it("lê a quantidade do nome", () => {
    expect(quantidadeDoNome("2x Pudim Marcia")).toBe(2);
    expect(quantidadeDoNome("30x Pudins Baffs")).toBe(30);
    expect(quantidadeDoNome("Pudim Festival 7 (10)")).toBe(10);
    expect(quantidadeDoNome("Pudim Joao")).toBeNull();
  });

  it("tira quantidade e produto do nome do cliente", () => {
    expect(clienteDoNome("2x Pudim Marcia")).toBe("Marcia");
    expect(clienteDoNome("Pudim Brenda")).toBe("Brenda");
    expect(clienteDoNome("30x Pudins Baffs")).toBe("Baffs");
    expect(clienteDoNome("3x Geladinhos Júlia")).toBe("Júlia");
    expect(clienteDoNome("Pudim Festival 7 (10)")).toBe("Festival 7");
    expect(clienteDoNome("")).toBe("Cliente da planilha");
  });

  it("converte a data do Excel e usa o dia 15 quando só há o mês", () => {
    expect(interpretarLinha(linha({}), 2026).venda).toMatchObject({ data: "2026-08-02", dataAproximada: false });
    expect(interpretarLinha(linha({ mes: 5, dataBruta: "JUNHO" }), 2026).venda).toMatchObject({
      data: "2026-06-15",
      dataAproximada: true,
    });
  });

  it("estima a quantidade pelo valor quando o nome não diz", () => {
    const v = interpretarLinha(linha({ nome: "Pudins Baffs", categoria: "Pudim Mini", valor: 200 }), 2026).venda;
    expect(v).toMatchObject({ quantidade: 25, quantidadeEstimada: true, tamanho: "mini" });
  });

  it("marca para conferir quando o valor por unidade foge do normal", () => {
    expect(interpretarLinha(linha({ valor: 54 }), 2026).venda?.conferir).toBe(true);
    expect(interpretarLinha(linha({ valor: 25 }), 2026).venda?.conferir).toBe(false);
  });

  it("ignora exemplos, frete, unha e rodapé", () => {
    expect(interpretarLinha(linha({ valor: 0.01 }), 2026).ignorada).toBeTruthy();
    expect(interpretarLinha(linha({ categoria: "Frete", valor: 35 }), 2026).ignorada).toBeTruthy();
    expect(interpretarLinha(linha({ categoria: "Unha", valor: 20 }), 2026).ignorada).toBeTruthy();
    expect(interpretarLinha(linha({ nome: "@garotadasplanilhas", categoria: "" }), 2026).ignorada).toBeTruthy();
  });

  it("junta o mesmo cliente no mesmo dia num pedido, com marca para não duplicar", () => {
    const a = interpretarLinha(linha({ nome: "1x Pudim Giovanna", linha: 20 }), 2026).venda!;
    const b = interpretarLinha(linha({ nome: "1x Pudim Giovanna", categoria: "Pudim Mini", valor: 8, linha: 21 }), 2026).venda!;
    const c = interpretarLinha(linha({ nome: "1x Pudim Célia", linha: 22 }), 2026).venda!;
    const pedidos = agruparEmPedidos([a, b, c]);
    expect(pedidos).toHaveLength(2);
    const giovanna = pedidos.find((p) => p.cliente === "Giovanna")!;
    expect(giovanna.vendas).toHaveLength(2);
    expect(giovanna.valorTotal).toBe(35);
    expect(giovanna.marca).toBe("[planilha:Agosto:L20]");
  });
});
