import { pedidoPendente } from "./pedidos-engine";
import type { CapacidadeForma, ConfigPlanejamento, PedidoComDetalhes } from "./types";

/**
 * Planejador de capacidade (sem banco, roda no servidor e no navegador).
 *
 * Responde: em que dia produzir cada pedido, quando começar e se cabe tudo,
 * respeitando:
 * - forno: cada fornada é de UMA receita + UM tamanho, leva o tempo de forno
 *   da forma + um tempo extra (preparo/troca), e o dia tem N horas de trabalho;
 * - geladeira: cada pudim ocupa 1/capacidade_geladeira da geladeira desde o
 *   dia em que é feito até o dia da entrega;
 * - tempo mínimo de geladeira: produzir pelo menos ⌈horas/24⌉ dia(s) antes
 *   (mínimo 1);
 * - validade: produzir no máximo `validadeDias` dias antes da entrega.
 *
 * Estratégia: agenda de trás para frente (o mais perto possível da entrega,
 * para o pudim chegar fresco e a geladeira lotar menos), dia a dia. Em cada
 * dia, atende primeiro quem tem a janela de produção mais apertada.
 * Pedidos grandes podem ser divididos em vários dias.
 */

export interface Demanda {
  chave: string;
  pedidoId: number | null;
  clienteNome: string;
  receitaId: number;
  receitaNome: string;
  formaId: number;
  formaNome: string;
  unidades: number;
  /** Data de entrega AAAA-MM-DD. */
  entrega: string;
  simulada?: boolean;
}

/** Pudins já feitos que ficam na geladeira até a entrega. */
export interface OcupacaoFixa {
  formaId: number;
  unidades: number;
  entrega: string;
}

export interface LotePlano {
  receitaId: number;
  formaId: number;
  receitaNome: string;
  formaNome: string;
  unidades: number;
  fornadas: number;
  minutos: number;
  pedidos: Array<{ chave: string; pedidoId: number | null; clienteNome: string; unidades: number; entrega: string; simulada: boolean }>;
}

export interface DiaPlano {
  data: string;
  lotes: LotePlano[];
  minutosUsados: number;
  minutosDisponiveis: number;
  /** 0–1 (pode passar de 1 só por pudins já prontos que não estavam no plano). */
  ocupacaoForno: number;
  ocupacaoGeladeira: number;
}

export type MotivoNaoAgendado = "SEM_CAPACIDADE" | "ENTREGA_PASSOU" | "SEM_TEMPO" | "FORNO" | "GELADEIRA" | "FORNO_E_GELADEIRA";

export interface NaoAgendado {
  chave: string;
  pedidoId: number | null;
  clienteNome: string;
  receitaNome: string;
  formaNome: string;
  unidades: number;
  entrega: string;
  motivo: MotivoNaoAgendado;
  simulada: boolean;
}

export interface PlanoProducao {
  dias: DiaPlano[];
  naoAgendados: NaoAgendado[];
  viavel: boolean;
  primeiroDia: string | null;
  diaMaisCheio: DiaPlano | null;
  picoGeladeira: { data: string; ocupacao: number } | null;
  totalUnidades: number;
  totalFornadas: number;
  minutosTotais: number;
}

export const MOTIVO_LABEL: Record<MotivoNaoAgendado, string> = {
  SEM_CAPACIDADE: "Falta cadastrar a capacidade desta forma",
  ENTREGA_PASSOU: "A data de entrega já passou",
  SEM_TEMPO: "Não dá mais tempo de produzir e gelar até a entrega",
  FORNO: "O forno está lotado nos dias possíveis",
  GELADEIRA: "A geladeira está lotada nos dias possíveis",
  FORNO_E_GELADEIRA: "Forno e geladeira lotados nos dias possíveis",
};

// ---------------------------------------------------------------------------
// Datas de calendário (AAAA-MM-DD) — sempre ao meio-dia UTC, sem fuso.
// ---------------------------------------------------------------------------
export function somarDias(dia: string, n: number): string {
  const d = new Date(`${dia.slice(0, 10)}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function diaDaSemana(dia: string): number {
  return new Date(`${dia.slice(0, 10)}T12:00:00.000Z`).getUTCDay();
}

/** Dias de antecedência mínima para o pudim gelar. */
export function antecedenciaDias(cap: CapacidadeForma): number {
  return Math.max(1, Math.ceil(cap.tempoGeladeiraH / 24));
}

const EPS = 1e-9;

// ---------------------------------------------------------------------------
// Entrada a partir dos pedidos
// ---------------------------------------------------------------------------
/**
 * O que falta produzir: itens de pedidos pendentes cuja ordem ainda não foi
 * concluída. Itens já produzidos (ordem concluída) só ocupam a geladeira até
 * a entrega.
 */
export function demandasDosPedidos(
  pedidos: PedidoComDetalhes[],
): { demandas: Demanda[]; ocupacaoFixa: OcupacaoFixa[] } {
  const demandas: Demanda[] = [];
  const ocupacaoFixa: OcupacaoFixa[] = [];
  for (const p of pedidos) {
    if (!pedidoPendente(p.status)) continue;
    const entrega = p.dataEntrega.slice(0, 10);
    for (const it of p.itens) {
      const produzido = p.status === "PRONTO" || it.ordemStatus === "CONCLUIDA";
      if (produzido) {
        ocupacaoFixa.push({ formaId: it.formaId, unidades: it.quantidade, entrega });
        continue;
      }
      demandas.push({
        chave: `item-${it.id}`,
        pedidoId: p.id,
        clienteNome: p.clienteNome,
        receitaId: it.receitaId,
        receitaNome: it.receitaNome,
        formaId: it.formaId,
        formaNome: it.formaNome,
        unidades: it.quantidade,
        entrega,
      });
    }
  }
  return { demandas, ocupacaoFixa };
}

// ---------------------------------------------------------------------------
// Planejador
// ---------------------------------------------------------------------------
interface EstadoDia {
  minutos: number;
  geladeira: number;
  lotes: Map<string, LotePlano>;
}

interface Trabalho {
  d: Demanda;
  cap: CapacidadeForma;
  inicio: string; // dia mais cedo possível (validade / hoje)
  fim: string; // dia mais tarde possível (gelar a tempo)
  restante: number;
  bloqueioForno: boolean;
  bloqueioGeladeira: boolean;
}

export function planejarProducao(entrada: {
  hoje: string;
  config: ConfigPlanejamento;
  capacidades: CapacidadeForma[];
  demandas: Demanda[];
  ocupacaoFixa?: OcupacaoFixa[];
}): PlanoProducao {
  const { hoje, config } = entrada;
  const capMap = new Map(entrada.capacidades.map((c) => [c.formaId, c]));
  const folga = new Set(config.diasFolga);
  const minutosDia = Math.max(0, Math.round(config.horasTrabalhoDia * 60));
  const dias = new Map<string, EstadoDia>();
  const estado = (dia: string): EstadoDia => {
    let e = dias.get(dia);
    if (!e) {
      e = { minutos: 0, geladeira: 0, lotes: new Map() };
      dias.set(dia, e);
    }
    return e;
  };

  // Pudins já prontos ocupam a geladeira de hoje até a véspera da entrega.
  for (const o of entrada.ocupacaoFixa ?? []) {
    const cap = capMap.get(o.formaId);
    if (!cap) continue;
    for (let d = hoje; d < o.entrega; d = somarDias(d, 1)) {
      estado(d).geladeira += o.unidades / cap.capacidadeGeladeira;
    }
  }

  const naoAgendados: NaoAgendado[] = [];
  const recusar = (d: Demanda, unidades: number, motivo: MotivoNaoAgendado) =>
    naoAgendados.push({
      chave: d.chave,
      pedidoId: d.pedidoId,
      clienteNome: d.clienteNome,
      receitaNome: d.receitaNome,
      formaNome: d.formaNome,
      unidades,
      entrega: d.entrega,
      motivo,
      simulada: Boolean(d.simulada),
    });

  const trabalhos: Trabalho[] = [];
  for (const d of entrada.demandas) {
    if (d.unidades <= 0) continue;
    const cap = capMap.get(d.formaId);
    if (!cap) {
      recusar(d, d.unidades, "SEM_CAPACIDADE");
      continue;
    }
    if (d.entrega < hoje) {
      recusar(d, d.unidades, "ENTREGA_PASSOU");
      continue;
    }
    const fim = somarDias(d.entrega, -antecedenciaDias(cap));
    const limiteValidade = somarDias(d.entrega, -cap.validadeDias);
    const inicio = limiteValidade > hoje ? limiteValidade : hoje;
    if (fim < inicio) {
      recusar(d, d.unidades, "SEM_TEMPO");
      continue;
    }
    trabalhos.push({ d, cap, inicio, fim, restante: d.unidades, bloqueioForno: false, bloqueioGeladeira: false });
  }

  const ultimoDia = trabalhos.reduce((max, t) => (t.fim > max ? t.fim : max), hoje);

  // Duas fases: primeiro os pedidos aceitos, depois os simulados no que sobrou.
  // Assim simular um pedido nunca tira espaço de quem já pediu.
  for (const faseSimulada of [false, true]) {
    for (let dia = ultimoDia; dia >= hoje; dia = somarDias(dia, -1)) {
      const disponiveis = trabalhos.filter(
        (t) => Boolean(t.d.simulada) === faseSimulada && t.restante > 0 && t.inicio <= dia && dia <= t.fim,
      );
      if (!disponiveis.length) continue;
      if (folga.has(diaDaSemana(dia)) || minutosDia === 0) {
        for (const t of disponiveis) t.bloqueioForno = true;
        continue;
      }
      // Janela que fecha primeiro (indo para trás) tem prioridade; depois, entrega mais cedo.
      disponiveis.sort(
        (a, b) =>
          b.inicio.localeCompare(a.inicio) ||
          a.d.entrega.localeCompare(b.d.entrega) ||
          a.d.chave.localeCompare(b.d.chave),
      );
      const e = estado(dia);
      for (const t of disponiveis) {
        const { cap, d } = t;
        const chaveLote = `${d.receitaId}:${d.formaId}`;
        const lote = e.lotes.get(chaveLote);
        const jaNoLote = lote?.unidades ?? 0;
        const porFornada = cap.tempoFornoMin + config.minutosExtraFornada;
  
        // Forno: vaga na última fornada aberta + fornadas novas que cabem no dia.
        const vagaAberta = jaNoLote % cap.capacidadeForno === 0 ? 0 : cap.capacidadeForno - (jaNoLote % cap.capacidadeForno);
        const fornadasLivres = Math.floor((minutosDia - e.minutos) / porFornada + EPS);
        const maxForno = vagaAberta + Math.max(0, fornadasLivres) * cap.capacidadeForno;
  
        // Geladeira: espaço livre em todas as noites até a entrega.
        let livreGeladeira = Infinity;
        for (let g = dia; g < d.entrega; g = somarDias(g, 1)) {
          livreGeladeira = Math.min(livreGeladeira, 1 - (dias.get(g)?.geladeira ?? 0));
        }
        const maxGeladeira = Math.max(0, Math.floor(livreGeladeira * cap.capacidadeGeladeira + EPS));
  
        const k = Math.min(t.restante, maxForno, maxGeladeira);
        if (maxForno < t.restante) t.bloqueioForno = true;
        if (maxGeladeira < t.restante) t.bloqueioGeladeira = true;
        if (k <= 0) continue;
  
        const novasFornadas =
          Math.ceil((jaNoLote + k) / cap.capacidadeForno) - Math.ceil(jaNoLote / cap.capacidadeForno);
        e.minutos += novasFornadas * porFornada;
        for (let g = dia; g < d.entrega; g = somarDias(g, 1)) {
          estado(g).geladeira += k / cap.capacidadeGeladeira;
        }
        const alvo =
          lote ??
          ({
            receitaId: d.receitaId,
            formaId: d.formaId,
            receitaNome: d.receitaNome,
            formaNome: d.formaNome,
            unidades: 0,
            fornadas: 0,
            minutos: 0,
            pedidos: [],
          } satisfies LotePlano);
        alvo.unidades += k;
        alvo.fornadas = Math.ceil(alvo.unidades / cap.capacidadeForno);
        alvo.minutos = alvo.fornadas * porFornada;
        alvo.pedidos.push({
          chave: d.chave,
          pedidoId: d.pedidoId,
          clienteNome: d.clienteNome,
          unidades: k,
          entrega: d.entrega,
          simulada: Boolean(d.simulada),
        });
        e.lotes.set(chaveLote, alvo);
        t.restante -= k;
      }
    }
  }

  for (const t of trabalhos) {
    if (t.restante <= 0) continue;
    const motivo: MotivoNaoAgendado =
      t.bloqueioForno && t.bloqueioGeladeira ? "FORNO_E_GELADEIRA" : t.bloqueioGeladeira ? "GELADEIRA" : "FORNO";
    recusar(t.d, t.restante, motivo);
  }

  const diasPlano: DiaPlano[] = [...dias.entries()]
    .filter(([, e]) => e.lotes.size > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([data, e]) => ({
      data,
      lotes: [...e.lotes.values()].sort(
        (a, b) => a.formaNome.localeCompare(b.formaNome, "pt-BR") || a.receitaNome.localeCompare(b.receitaNome, "pt-BR"),
      ),
      minutosUsados: e.minutos,
      minutosDisponiveis: minutosDia,
      ocupacaoForno: minutosDia > 0 ? e.minutos / minutosDia : 0,
      ocupacaoGeladeira: e.geladeira,
    }));

  let picoGeladeira: PlanoProducao["picoGeladeira"] = null;
  for (const [data, e] of dias) {
    if (e.geladeira > EPS && (!picoGeladeira || e.geladeira > picoGeladeira.ocupacao)) {
      picoGeladeira = { data, ocupacao: e.geladeira };
    }
  }

  const diaMaisCheio = diasPlano.reduce<DiaPlano | null>(
    (max, d) => (!max || d.ocupacaoForno > max.ocupacaoForno ? d : max),
    null,
  );

  return {
    dias: diasPlano,
    naoAgendados: naoAgendados.sort((a, b) => a.entrega.localeCompare(b.entrega)),
    viavel: naoAgendados.length === 0,
    primeiroDia: diasPlano[0]?.data ?? null,
    diaMaisCheio,
    picoGeladeira,
    totalUnidades: diasPlano.reduce((s, d) => s + d.lotes.reduce((x, l) => x + l.unidades, 0), 0),
    totalFornadas: diasPlano.reduce((s, d) => s + d.lotes.reduce((x, l) => x + l.fornadas, 0), 0),
    minutosTotais: diasPlano.reduce((s, d) => s + d.minutosUsados, 0),
  };
}
