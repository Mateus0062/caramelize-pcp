import { pedidoPendente } from "./pedidos-engine";
import type { ArranjoForno, CapacidadeForma, ConfigPlanejamento, PedidoComDetalhes } from "./types";

/**
 * Planejador de capacidade (sem banco, roda no servidor e no navegador).
 *
 * Responde: em que dia produzir cada pedido, quando começar e se cabe tudo,
 * respeitando:
 * - forno: cada fornada é de UMA receita, mas pode misturar tamanhos, desde
 *   que caiba numa das combinações cadastradas (ex.: 1 médio + 7 minis) ou no
 *   máximo de um tamanho sozinho. A fornada leva o tempo de forno do maior
 *   item + um tempo extra (preparo/troca); o dia tem N horas de forno;
 * - formas que não vão ao forno (ex.: geladinho) só ocupam a geladeira;
 * - geladeira: cada pudim ocupa 1/capacidade_geladeira da geladeira desde o
 *   dia em que é feito até o dia da entrega;
 * - tempo mínimo de geladeira: produzir pelo menos ⌈horas/24⌉ dia(s) antes
 *   (mínimo 1);
 * - validade: produzir no máximo `validadeDias` dias antes da entrega.
 *
 * Estratégia: agenda de trás para frente (o mais perto possível da entrega,
 * para o pudim chegar fresco e a geladeira lotar menos), dia a dia. Em cada
 * dia, atende primeiro quem tem a janela de produção mais apertada. Pedidos
 * grandes podem ser divididos em vários dias. Pedidos simulados entram só
 * depois, no espaço que sobrou.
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
  vaiAoForno: boolean;
  pedidos: Array<{ chave: string; pedidoId: number | null; clienteNome: string; unidades: number; entrega: string; simulada: boolean }>;
}

export interface FornadaPlano {
  receitaId: number;
  receitaNome: string;
  itens: Array<{ formaId: number; formaNome: string; unidades: number }>;
  /** Tempo de forno do maior item + minutos extras por fornada. */
  minutos: number;
}

export interface DiaPlano {
  data: string;
  lotes: LotePlano[];
  fornadas: FornadaPlano[];
  minutosUsados: number;
  minutosDisponiveis: number;
  /** 0–1. */
  ocupacaoForno: number;
  /** 0–1 (pode passar de 1 só por pudins já prontos que não estavam no plano). */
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

/** A forma precisa de forno e tem capacidade/tempo de forno cadastrados. */
function assa(cap: CapacidadeForma | undefined): cap is CapacidadeForma & { capacidadeForno: number; tempoFornoMin: number } {
  return Boolean(cap?.usaForno && cap.capacidadeForno && cap.tempoFornoMin);
}

// ---------------------------------------------------------------------------
// Fornadas: empacotar pudins de uma receita nas combinações que cabem no forno
// ---------------------------------------------------------------------------
export interface Fornada {
  itens: Map<number, number>;
  /** Só o tempo de forno do maior item (sem o extra por fornada). */
  minutosForno: number;
}

/**
 * Combinações possíveis: cada tamanho sozinho (capacidade por fornada) + as
 * combinações mistas cadastradas que só usem formas que vão ao forno.
 */
export function combinacoesDoForno(
  capacidades: CapacidadeForma[],
  arranjos: ArranjoForno[],
): Array<Map<number, number>> {
  const capMap = new Map(capacidades.map((c) => [c.formaId, c]));
  const lista: Array<Map<number, number>> = [];
  for (const c of capacidades) {
    if (assa(c)) lista.push(new Map([[c.formaId, c.capacidadeForno]]));
  }
  for (const a of arranjos) {
    const itens = a.itens.filter((i) => i.quantidade > 0);
    if (itens.length && itens.every((i) => assa(capMap.get(i.formaId)))) {
      lista.push(new Map(itens.map((i) => [i.formaId, i.quantidade])));
    }
  }
  return lista;
}

function compararLex(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/**
 * Divide os pudins (de UMA receita) em fornadas. Guloso: a cada fornada,
 * escolhe a combinação que leva mais dos itens mais demorados (os grandes
 * primeiro) e completa com os menores — assim os minis "pegam carona" na
 * fornada de um grande sem custar tempo a mais.
 */
export function montarFornadas(
  contagem: Map<number, number>,
  capacidades: CapacidadeForma[],
  combinacoes: Array<Map<number, number>>,
): Fornada[] {
  const capMap = new Map(capacidades.map((c) => [c.formaId, c]));
  const resto = new Map([...contagem].filter(([, n]) => n > 0));
  const tempo = (formaId: number) => capMap.get(formaId)?.tempoFornoMin ?? 0;
  const ordem = [...resto.keys()].sort((a, b) => tempo(b) - tempo(a) || a - b);
  const fornadas: Fornada[] = [];

  while (resto.size) {
    let melhor: Map<number, number> | null = null;
    let melhorChave: number[] = [];
    for (const comb of combinacoes) {
      const chave = ordem.map((f) => Math.min(comb.get(f) ?? 0, resto.get(f) ?? 0));
      if (chave.every((v) => v === 0)) continue;
      if (melhor === null || compararLex(chave, melhorChave) > 0) {
        melhor = comb;
        melhorChave = chave;
      }
    }
    if (!melhor) break; // nenhuma combinação leva o que sobrou (não deveria acontecer)
    const itens = new Map<number, number>();
    ordem.forEach((f, i) => {
      if (melhorChave[i] > 0) {
        itens.set(f, melhorChave[i]);
        const r = (resto.get(f) ?? 0) - melhorChave[i];
        if (r > 0) resto.set(f, r);
        else resto.delete(f);
      }
    });
    fornadas.push({ itens, minutosForno: Math.max(...[...itens.keys()].map(tempo)) });
  }
  return fornadas;
}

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
  geladeira: number;
  /** Pudins que vão ao forno, por receita → forma → unidades. */
  forno: Map<number, Map<number, number>>;
  /** Minutos de forno de cada receita (fornadas já montadas). */
  minutosReceita: Map<number, number>;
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
  const { hoje, config, capacidades } = entrada;
  const capMap = new Map(capacidades.map((c) => [c.formaId, c]));
  const combinacoes = combinacoesDoForno(capacidades, config.arranjosForno ?? []);
  const folga = new Set(config.diasFolga);
  const minutosDia = Math.max(0, Math.round(config.horasTrabalhoDia * 60));
  const extra = config.minutosExtraFornada;
  const dias = new Map<string, EstadoDia>();
  const estado = (dia: string): EstadoDia => {
    let e = dias.get(dia);
    if (!e) {
      e = { geladeira: 0, forno: new Map(), minutosReceita: new Map(), lotes: new Map() };
      dias.set(dia, e);
    }
    return e;
  };
  const minutosDaReceita = (contagem: Map<number, number>) =>
    montarFornadas(contagem, capacidades, combinacoes).reduce((s, f) => s + f.minutosForno + extra, 0);
  const minutosUsados = (e: EstadoDia) => [...e.minutosReceita.values()].reduce((s, m) => s + m, 0);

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
    if (!cap || (cap.usaForno && !assa(cap))) {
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
      if (folga.has(diaDaSemana(dia))) {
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

        // Forno: maior quantidade que ainda cabe nas horas do dia (busca binária,
        // remontando as fornadas da receita com os pudins a mais).
        let maxForno = t.restante;
        let minutosComK = (k: number) => k * 0; // forma sem forno: não gasta forno
        if (cap.usaForno) {
          const contagemAtual = e.forno.get(d.receitaId) ?? new Map<number, number>();
          const outrasReceitas = minutosUsados(e) - (e.minutosReceita.get(d.receitaId) ?? 0);
          minutosComK = (k: number) => {
            const c = new Map(contagemAtual);
            c.set(d.formaId, (c.get(d.formaId) ?? 0) + k);
            return outrasReceitas + minutosDaReceita(c);
          };
          if (minutosComK(t.restante) > minutosDia) {
            let lo = 0;
            let hi = t.restante;
            while (lo < hi) {
              const meio = Math.ceil((lo + hi) / 2);
              if (minutosComK(meio) <= minutosDia) lo = meio;
              else hi = meio - 1;
            }
            maxForno = lo;
          }
        }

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

        if (cap.usaForno) {
          const contagem = e.forno.get(d.receitaId) ?? new Map<number, number>();
          contagem.set(d.formaId, (contagem.get(d.formaId) ?? 0) + k);
          e.forno.set(d.receitaId, contagem);
          e.minutosReceita.set(d.receitaId, minutosDaReceita(contagem));
        }
        for (let g = dia; g < d.entrega; g = somarDias(g, 1)) {
          estado(g).geladeira += k / cap.capacidadeGeladeira;
        }
        const chaveLote = `${d.receitaId}:${d.formaId}`;
        const lote =
          e.lotes.get(chaveLote) ??
          ({
            receitaId: d.receitaId,
            formaId: d.formaId,
            receitaNome: d.receitaNome,
            formaNome: d.formaNome,
            unidades: 0,
            vaiAoForno: cap.usaForno,
            pedidos: [],
          } satisfies LotePlano);
        lote.unidades += k;
        lote.pedidos.push({
          chave: d.chave,
          pedidoId: d.pedidoId,
          clienteNome: d.clienteNome,
          unidades: k,
          entrega: d.entrega,
          simulada: Boolean(d.simulada),
        });
        e.lotes.set(chaveLote, lote);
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
    .map(([data, e]) => {
      const lotes = [...e.lotes.values()].sort(
        (a, b) => a.receitaNome.localeCompare(b.receitaNome, "pt-BR") || a.formaNome.localeCompare(b.formaNome, "pt-BR"),
      );
      const nomeForma = new Map(lotes.map((l) => [l.formaId, l.formaNome]));
      const nomeReceita = new Map(lotes.map((l) => [l.receitaId, l.receitaNome]));
      const fornadas: FornadaPlano[] = [];
      for (const [receitaId, contagem] of e.forno) {
        for (const f of montarFornadas(contagem, capacidades, combinacoes)) {
          fornadas.push({
            receitaId,
            receitaNome: nomeReceita.get(receitaId) ?? `Receita #${receitaId}`,
            itens: [...f.itens].map(([formaId, unidades]) => ({
              formaId,
              formaNome: nomeForma.get(formaId) ?? `Forma #${formaId}`,
              unidades,
            })),
            minutos: f.minutosForno + extra,
          });
        }
      }
      const usados = minutosUsados(e);
      return {
        data,
        lotes,
        fornadas,
        minutosUsados: usados,
        minutosDisponiveis: minutosDia,
        ocupacaoForno: minutosDia > 0 ? usados / minutosDia : 0,
        ocupacaoGeladeira: e.geladeira,
      };
    });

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
    totalFornadas: diasPlano.reduce((s, d) => s + d.fornadas.length, 0),
    minutosTotais: diasPlano.reduce((s, d) => s + d.minutosUsados, 0),
  };
}
