"use client";

import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  FlaskConical,
  Refrigerator,
  Save,
  Settings2,
  Flame,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { formatDateOnly, hojeISO, parseDecimal } from "@/lib/format";
import {
  demandasDosPedidos,
  MOTIVO_LABEL,
  planejarProducao,
  type DiaPlano,
  type PlanoProducao,
} from "@/lib/planejamento-engine";
import type {
  CapacidadeForma,
  DadosPlanejamento,
  FormaComDetalhes,
  PedidoComDetalhes,
  ReceitaComDetalhes,
} from "@/lib/types";

interface PlanejamentoViewProps {
  pedidos: PedidoComDetalhes[];
  receitas: ReceitaComDetalhes[];
  formas: FormaComDetalhes[];
  planejamento: DadosPlanejamento;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, type?: "success" | "error") => void;
}

const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const DIAS_SEMANA_LONGO = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

const inputCls = "w-full px-2.5 py-2 rounded-xl bg-creme border border-caramelo-200 text-sm";
const labelCls = "block text-[11px] font-semibold uppercase tracking-wider text-cacau-suave mb-1";

type CampoCap = "capacidadeForno" | "tempoFornoMin" | "capacidadeGeladeira" | "tempoGeladeiraH" | "validadeDias";
const CAMPOS_CAP: Array<{ campo: CampoCap; rotulo: string; dica: string }> = [
  { campo: "capacidadeForno", rotulo: "Por fornada", dica: "pudins" },
  { campo: "tempoFornoMin", rotulo: "Forno", dica: "min" },
  { campo: "capacidadeGeladeira", rotulo: "Na geladeira", dica: "pudins*" },
  { campo: "tempoGeladeiraH", rotulo: "Gelar no mínimo", dica: "horas" },
  { campo: "validadeDias", rotulo: "Validade", dica: "dias" },
];

function diaExtenso(dia: string): string {
  const d = new Date(`${dia}T12:00:00.000Z`);
  return `${DIAS_SEMANA_LONGO[d.getUTCDay()]}, ${formatDateOnly(d.toISOString()).slice(0, 5)}`;
}

function horas(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

function Barra({ valor, cor }: { valor: number; cor: string }) {
  const largura = Math.min(100, Math.max(0, valor * 100));
  return (
    <div className="h-2 rounded-full bg-caramelo-100 overflow-hidden" aria-hidden="true">
      <div className={`h-full rounded-full ${valor > 1 + 1e-9 ? "bg-red-600" : cor}`} style={{ width: `${largura}%` }} />
    </div>
  );
}

export function PlanejamentoView({ pedidos, receitas, formas, planejamento, onRefresh, onToast }: PlanejamentoViewProps) {
  const hoje = hojeISO();

  // ------------------------------------------------------------ configuração
  const [configAberta, setConfigAberta] = useState(planejamento.capacidades.length === 0);
  const [horasDia, setHorasDia] = useState("");
  const [extraFornada, setExtraFornada] = useState("");
  const [folga, setFolga] = useState<number[]>([]);
  const [caps, setCaps] = useState<Record<number, Record<CampoCap, string>>>({});
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    const c = planejamento.config;
    setHorasDia(String(c.horasTrabalhoDia).replace(".", ","));
    setExtraFornada(String(c.minutosExtraFornada));
    setFolga(c.diasFolga);
    const mapa: Record<number, Record<CampoCap, string>> = {};
    for (const f of formas) {
      const cap = planejamento.capacidades.find((x) => x.formaId === f.id);
      mapa[f.id] = {
        capacidadeForno: cap ? String(cap.capacidadeForno) : "",
        tempoFornoMin: cap ? String(cap.tempoFornoMin) : "",
        capacidadeGeladeira: cap ? String(cap.capacidadeGeladeira) : "",
        tempoGeladeiraH: cap ? String(cap.tempoGeladeiraH).replace(".", ",") : "",
        validadeDias: cap ? String(cap.validadeDias) : "",
      };
    }
    setCaps(mapa);
  }, [planejamento, formas]);

  const salvarConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const capacidades: CapacidadeForma[] = [];
    for (const f of formas) {
      const linha = caps[f.id];
      if (!linha) continue;
      const preenchidos = CAMPOS_CAP.filter((c) => linha[c.campo].trim() !== "");
      if (preenchidos.length === 0) continue;
      if (preenchidos.length < CAMPOS_CAP.length) {
        onToast(`Preencha todos os campos de "${f.nome}" (ou deixe a linha toda vazia).`, "error");
        return;
      }
      const num = (c: CampoCap) => parseDecimal(linha[c]);
      const valores = Object.fromEntries(CAMPOS_CAP.map((c) => [c.campo, num(c.campo)])) as Record<CampoCap, number>;
      if (Object.values(valores).some((v) => !Number.isFinite(v))) {
        onToast(`Há um número inválido em "${f.nome}".`, "error");
        return;
      }
      capacidades.push({ formaId: f.id, ...valores });
    }
    setSalvando(true);
    try {
      const res = await fetch("/api/planejamento", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          config: {
            horasTrabalhoDia: parseDecimal(horasDia),
            minutosExtraFornada: Number(extraFornada || 0),
            diasFolga: folga,
          },
          capacidades,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Erro ao salvar a capacidade");
      onToast("Capacidade da cozinha salva! O plano foi recalculado.");
      setConfigAberta(false);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao salvar", "error");
    } finally {
      setSalvando(false);
    }
  };

  // ------------------------------------------------------------ plano
  const entrada = useMemo(() => demandasDosPedidos(pedidos), [pedidos]);
  const plano = useMemo(
    () =>
      planejarProducao({
        hoje,
        config: planejamento.config,
        capacidades: planejamento.capacidades,
        demandas: entrada.demandas,
        ocupacaoFixa: entrada.ocupacaoFixa,
      }),
    [hoje, planejamento, entrada],
  );

  // ------------------------------------------------------------ simulador
  const [simReceita, setSimReceita] = useState(receitas[0] ? String(receitas[0].id) : "");
  const [simForma, setSimForma] = useState(formas[0] ? String(formas[0].id) : "");
  const [simQtd, setSimQtd] = useState("");
  const [simData, setSimData] = useState("");
  const simAtiva = Number(simQtd) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(simData) && simReceita !== "" && simForma !== "";

  const planoSim = useMemo<PlanoProducao | null>(() => {
    if (!simAtiva) return null;
    const receita = receitas.find((r) => String(r.id) === simReceita);
    const forma = formas.find((f) => String(f.id) === simForma);
    if (!receita || !forma) return null;
    return planejarProducao({
      hoje,
      config: planejamento.config,
      capacidades: planejamento.capacidades,
      demandas: [
        ...entrada.demandas,
        {
          chave: "simulado",
          pedidoId: null,
          clienteNome: "Pedido simulado",
          receitaId: receita.id,
          receitaNome: receita.nome,
          formaId: forma.id,
          formaNome: forma.nome,
          unidades: Math.floor(Number(simQtd)),
          entrega: simData,
          simulada: true,
        },
      ],
      ocupacaoFixa: entrada.ocupacaoFixa,
    });
  }, [simAtiva, simReceita, simForma, simQtd, simData, receitas, formas, hoje, planejamento, entrada]);

  const resultadoSim = useMemo(() => {
    if (!planoSim) return null;
    const simRecusado = planoSim.naoAgendados.filter((n) => n.simulada);
    const outrosAntes = plano.naoAgendados.reduce((s, n) => s + n.unidades, 0);
    const outrosDepois = planoSim.naoAgendados.filter((n) => !n.simulada).reduce((s, n) => s + n.unidades, 0);
    const diasSim = planoSim.dias
      .filter((d) => d.lotes.some((l) => l.pedidos.some((p) => p.simulada)))
      .map((d) => d.data);
    return {
      cabe: simRecusado.length === 0 && outrosDepois <= outrosAntes,
      recusado: simRecusado.reduce((s, n) => s + n.unidades, 0),
      motivo: simRecusado[0]?.motivo,
      prejudicaOutros: outrosDepois > outrosAntes,
      diasSim,
      primeiroDiaAntes: plano.primeiroDia,
      primeiroDiaDepois: planoSim.primeiroDia,
    };
  }, [plano, planoSim]);

  const planoExibido = planoSim ?? plano;
  const formasSemCapacidade = useMemo(() => {
    const ids = new Set(planejamento.capacidades.map((c) => c.formaId));
    const usadas = new Set(entrada.demandas.map((d) => d.formaId));
    return formas.filter((f) => usadas.has(f.id) && !ids.has(f.id));
  }, [planejamento, entrada, formas]);

  const semPedidos = entrada.demandas.length === 0;

  // ------------------------------------------------------------ render
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs uppercase tracking-[0.2em] text-caramelo-600 font-semibold">Capacidade & Agenda</p>
        <h2 className="font-display text-3xl sm:text-4xl font-semibold text-cacau mt-1">Planejamento da Produção</h2>
        <p className="text-sm text-cacau-suave mt-1 max-w-3xl">
          Calcula em que dia fazer cada pedido, respeitando o forno, a geladeira, o tempo de gelar e a validade. Muda sozinho a cada pedido novo — e dá para simular um pedido antes de aceitar.
        </p>
      </div>

      {/* Veredito */}
      {semPedidos ? (
        <div className="rounded-3xl border border-caramelo-200/70 bg-creme-claro p-6 flex items-start gap-3">
          <CalendarClock className="h-6 w-6 text-caramelo-600 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-display text-xl font-semibold text-cacau">Nada para produzir por enquanto</p>
            <p className="text-sm text-cacau-suave">
              Quando houver pedidos a entregar ainda não produzidos, a agenda aparece aqui. Use o simulador abaixo para testar um pedido.
            </p>
          </div>
        </div>
      ) : (
        <Veredito plano={plano} />
      )}

      {formasSemCapacidade.length > 0 && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 text-sm flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Há pedidos de formas sem capacidade cadastrada ({formasSemCapacidade.map((f) => f.nome).join(", ")}). Preencha em{" "}
            <button type="button" className="underline font-semibold cursor-pointer" onClick={() => setConfigAberta(true)}>
              Capacidade da cozinha
            </button>{" "}
            para que entrem no plano.
          </span>
        </div>
      )}

      {/* Simulador */}
      <section className="rounded-3xl border border-caramelo-200/70 bg-creme-claro p-5 space-y-4">
        <div className="flex items-center gap-2">
          <FlaskConical className="h-5 w-5 text-caramelo-600" aria-hidden="true" />
          <h3 className="font-display text-xl font-semibold text-cacau">E se chegar mais um pedido?</h3>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-[1.4fr_1.2fr_0.6fr_1fr_auto] gap-3 items-end">
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor="sim-receita" className={labelCls}>Receita</label>
            <select id="sim-receita" value={simReceita} onChange={(e) => setSimReceita(e.target.value)} className={inputCls}>
              {receitas.map((r) => (
                <option key={r.id} value={String(r.id)}>{r.nome}</option>
              ))}
            </select>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor="sim-forma" className={labelCls}>Tamanho</label>
            <select id="sim-forma" value={simForma} onChange={(e) => setSimForma(e.target.value)} className={inputCls}>
              {formas.map((f) => (
                <option key={f.id} value={String(f.id)}>{f.nome}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="sim-qtd" className={labelCls}>Qtd.</label>
            <input id="sim-qtd" type="number" min="1" step="1" value={simQtd} onChange={(e) => setSimQtd(e.target.value)} placeholder="Ex.: 10" className={inputCls} />
          </div>
          <div>
            <label htmlFor="sim-data" className={labelCls}>Entrega</label>
            <input id="sim-data" type="date" min={hoje} value={simData} onChange={(e) => setSimData(e.target.value)} className={inputCls} />
          </div>
          {simAtiva && (
            <button
              type="button"
              onClick={() => {
                setSimQtd("");
                setSimData("");
              }}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-caramelo-200 text-xs font-semibold text-cacau hover:bg-caramelo-50 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" /> Limpar
            </button>
          )}
        </div>
        {resultadoSim && (
          <div
            role="status"
            className={`rounded-2xl px-4 py-3 text-sm border ${
              resultadoSim.cabe ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-red-50 border-red-200 text-red-900"
            }`}
          >
            {resultadoSim.cabe ? (
              <>
                <strong>Cabe!</strong> Produzir em {resultadoSim.diasSim.map(diaExtenso).join(" e ")}.
                {resultadoSim.primeiroDiaAntes && resultadoSim.primeiroDiaDepois && resultadoSim.primeiroDiaDepois < resultadoSim.primeiroDiaAntes && (
                  <> Mas a produção precisaria começar antes: em {diaExtenso(resultadoSim.primeiroDiaDepois)}.</>
                )}{" "}
                A agenda abaixo já mostra como ficaria (pedido simulado em destaque).
              </>
            ) : resultadoSim.recusado > 0 ? (
              <>
                <strong>Não cabe:</strong> {resultadoSim.recusado} pudim(ns) ficariam sem dia de produção
                {resultadoSim.motivo ? ` — ${MOTIVO_LABEL[resultadoSim.motivo].toLowerCase()}` : ""}. Tente outra data de entrega ou menos unidades.
              </>
            ) : (
              <>
                <strong>Cuidado:</strong> esse pedido caberia, mas tiraria espaço de pedidos já aceitos. Veja abaixo quais ficariam sem dia.
              </>
            )}
          </div>
        )}
      </section>

      {/* Não agendados */}
      {planoExibido.naoAgendados.length > 0 && (
        <section className="rounded-3xl border border-red-200 bg-red-50/60 p-5 space-y-3">
          <h3 className="font-display text-xl font-semibold text-red-900 flex items-center gap-2">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" /> Sem dia de produção
          </h3>
          <ul className="space-y-2">
            {planoExibido.naoAgendados.map((n) => (
              <li key={`${n.chave}-${n.motivo}`} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-creme-claro border border-red-100 px-4 py-2.5 text-sm">
                <span className="text-cacau">
                  <strong>{n.unidades}× {n.formaNome}</strong> — {n.receitaNome} ·{" "}
                  {n.simulada ? <em>pedido simulado</em> : <>pedido #{n.pedidoId} ({n.clienteNome})</>} · entrega {formatDateOnly(n.entrega + "T12:00:00.000Z")}
                </span>
                <span className="text-xs font-semibold text-red-800">{MOTIVO_LABEL[n.motivo]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Agenda */}
      {planoExibido.dias.length > 0 && (
        <section className="space-y-3">
          <h3 className="font-display text-2xl font-semibold text-cacau">Agenda de produção</h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {planoExibido.dias.map((d) => (
              <DiaCard key={d.data} dia={d} />
            ))}
          </div>
          <p className="text-xs text-cacau-suave">
            Fornadas de uma receita + um tamanho por vez. Cada fornada conta o tempo de forno + {planejamento.config.minutosExtraFornada} min de preparo/troca.
            A geladeira mostra quanto dela estará ocupada na noite daquele dia.
          </p>
        </section>
      )}

      {/* Configuração */}
      <section className="rounded-3xl border border-caramelo-200/70 bg-creme-claro">
        <button
          type="button"
          aria-expanded={configAberta}
          onClick={() => setConfigAberta((v) => !v)}
          className="w-full flex items-center justify-between gap-3 p-5 text-left cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <Settings2 className="h-5 w-5 text-caramelo-600" aria-hidden="true" />
            <span className="font-display text-xl font-semibold text-cacau">Capacidade da cozinha</span>
            <span className="text-xs text-cacau-suave hidden sm:inline">
              · {planejamento.config.horasTrabalhoDia}h/dia · {planejamento.capacidades.length} de {formas.length} formas configuradas
            </span>
          </span>
          <ChevronDown className={`h-5 w-5 text-cacau-suave transition ${configAberta ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        {configAberta && (
          <form onSubmit={salvarConfig} className="px-5 pb-5 space-y-5 border-t border-caramelo-200/60 pt-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="cfg-horas" className={labelCls}>Horas de forno por dia</label>
                <input id="cfg-horas" inputMode="decimal" required value={horasDia} onChange={(e) => setHorasDia(e.target.value)} className={inputCls} />
                <p className="text-[11px] text-cacau-suave mt-1">Quanto tempo ela consegue usar o forno num dia de produção.</p>
              </div>
              <div>
                <label htmlFor="cfg-extra" className={labelCls}>Minutos extras por fornada</label>
                <input id="cfg-extra" type="number" min="0" step="1" required value={extraFornada} onChange={(e) => setExtraFornada(e.target.value)} className={inputCls} />
                <p className="text-[11px] text-cacau-suave mt-1">Preparar massa, caramelizar formas, tirar e pôr no forno.</p>
              </div>
              <fieldset>
                <legend className={labelCls}>Dias de folga</legend>
                <div className="flex flex-wrap gap-1.5">
                  {DIAS_SEMANA.map((nome, i) => {
                    const ativo = folga.includes(i);
                    return (
                      <button
                        key={nome}
                        type="button"
                        aria-pressed={ativo}
                        onClick={() => setFolga((prev) => (ativo ? prev.filter((x) => x !== i) : [...prev, i]))}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                          ativo ? "bg-cacau text-creme-claro border-cacau" : "bg-creme border-caramelo-200 text-cacau"
                        }`}
                      >
                        {nome}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-cacau-suave border-b border-caramelo-100">
                    <th className="py-2 pr-3">Forma</th>
                    {CAMPOS_CAP.map((c) => (
                      <th key={c.campo} className="py-2 pr-2 font-semibold">
                        {c.rotulo} <span className="normal-case font-normal">({c.dica})</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-caramelo-100/70">
                  {formas.map((f) => (
                    <tr key={f.id}>
                      <td className="py-2 pr-3 font-medium text-cacau whitespace-nowrap">{f.nome}</td>
                      {CAMPOS_CAP.map((c) => (
                        <td key={c.campo} className="py-2 pr-2">
                          <input
                            aria-label={`${c.rotulo} (${c.dica}) — ${f.nome}`}
                            inputMode="decimal"
                            value={caps[f.id]?.[c.campo] ?? ""}
                            onChange={(e) =>
                              setCaps((prev) => ({ ...prev, [f.id]: { ...prev[f.id], [c.campo]: e.target.value } }))
                            }
                            className={inputCls + " w-24"}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-cacau-suave">
              * Quantos pudins daquele tamanho caberiam na geladeira se ela estivesse só com eles. Tempo mínimo de geladeira de até 24h = produzir na véspera; mais que isso, dois dias antes. Validade = quantos dias antes da entrega o pudim pode ser feito. Deixe a linha vazia para formas que ela não produz.
            </p>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={salvando}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-caramelo-600 text-sm font-semibold text-creme-claro hover:bg-caramelo-700 disabled:opacity-60 cursor-pointer"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                {salvando ? "Salvando..." : "Salvar capacidade"}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

function Veredito({ plano }: { plano: PlanoProducao }) {
  if (plano.viavel) {
    return (
      <div className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5 sm:p-6 space-y-4">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="h-7 w-7 text-emerald-700 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-display text-2xl font-semibold text-emerald-900">Dá conta de tudo!</p>
            <p className="text-sm text-emerald-900/80">
              {plano.primeiroDia ? <>Comece em <strong>{diaExtenso(plano.primeiroDia)}</strong>.</> : null}{" "}
              São {plano.totalUnidades} pudins em {plano.totalFornadas} fornada(s), {horas(plano.minutosTotais)} de forno no total.
            </p>
          </div>
        </div>
        <Destaques plano={plano} />
      </div>
    );
  }
  const faltam = plano.naoAgendados.reduce((s, n) => s + n.unidades, 0);
  return (
    <div className="rounded-3xl border border-red-200 bg-red-50 p-5 sm:p-6 space-y-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-7 w-7 text-red-700 shrink-0" aria-hidden="true" />
        <div>
          <p className="font-display text-2xl font-semibold text-red-900">Não cabe tudo: {faltam} pudim(ns) sem dia</p>
          <p className="text-sm text-red-900/80">
            Veja abaixo quais e por quê. Opções: renegociar a data de entrega, aumentar as horas de forno ou recusar pedidos novos.
            {plano.primeiroDia ? <> O restante começa em <strong>{diaExtenso(plano.primeiroDia)}</strong>.</> : null}
          </p>
        </div>
      </div>
      <Destaques plano={plano} />
    </div>
  );
}

function Destaques({ plano }: { plano: PlanoProducao }) {
  if (!plano.diaMaisCheio && !plano.picoGeladeira) return null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {plano.diaMaisCheio && (
        <div className="rounded-2xl bg-creme-claro/80 border border-caramelo-100 p-3 text-sm">
          <p className="text-[11px] uppercase tracking-wider text-cacau-suave font-semibold flex items-center gap-1">
            <Flame className="h-3.5 w-3.5" aria-hidden="true" /> Dia mais puxado
          </p>
          <p className="text-cacau mt-0.5">
            <strong>{diaExtenso(plano.diaMaisCheio.data)}</strong> — {horas(plano.diaMaisCheio.minutosUsados)} de forno ({pct(plano.diaMaisCheio.ocupacaoForno)})
          </p>
        </div>
      )}
      {plano.picoGeladeira && (
        <div className="rounded-2xl bg-creme-claro/80 border border-caramelo-100 p-3 text-sm">
          <p className="text-[11px] uppercase tracking-wider text-cacau-suave font-semibold flex items-center gap-1">
            <Refrigerator className="h-3.5 w-3.5" aria-hidden="true" /> Geladeira mais cheia
          </p>
          <p className="text-cacau mt-0.5">
            <strong>{diaExtenso(plano.picoGeladeira.data)}</strong> — {pct(plano.picoGeladeira.ocupacao)} ocupada
          </p>
        </div>
      )}
    </div>
  );
}

function DiaCard({ dia }: { dia: DiaPlano }) {
  const temSimulado = dia.lotes.some((l) => l.pedidos.some((p) => p.simulada));
  return (
    <article className={`rounded-3xl border bg-creme-claro p-4 space-y-3 ${temSimulado ? "border-violet-300 ring-2 ring-violet-100" : "border-caramelo-200/70"}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="font-display text-lg font-semibold text-cacau capitalize">{diaExtenso(dia.data)}</h4>
        <span className="text-xs text-cacau-suave">
          {horas(dia.minutosUsados)} de {horas(dia.minutosDisponiveis)}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 text-[11px] text-cacau-suave">
        <div className="space-y-1">
          <span className="flex items-center gap-1"><Flame className="h-3 w-3" aria-hidden="true" /> Forno {pct(dia.ocupacaoForno)}</span>
          <Barra valor={dia.ocupacaoForno} cor="bg-caramelo-500" />
        </div>
        <div className="space-y-1">
          <span className="flex items-center gap-1"><Refrigerator className="h-3 w-3" aria-hidden="true" /> Geladeira {pct(dia.ocupacaoGeladeira)}</span>
          <Barra valor={dia.ocupacaoGeladeira} cor="bg-sky-500" />
        </div>
      </div>
      <ul className="space-y-2">
        {dia.lotes.map((l) => (
          <li key={`${l.receitaId}-${l.formaId}`} className="rounded-2xl bg-creme border border-caramelo-100 px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-cacau">
                {l.unidades}× {l.formaNome} — {l.receitaNome}
              </p>
              <span className="text-xs text-cacau-suave shrink-0">{l.fornadas} fornada(s)</span>
            </div>
            <p className="text-[11px] text-cacau-suave mt-0.5">
              {l.pedidos.map((p, i) => (
                <span key={`${p.chave}-${i}`} className={p.simulada ? "font-semibold text-violet-700" : ""}>
                  {i > 0 ? " · " : ""}
                  {p.simulada ? "simulado" : `#${p.pedidoId} ${p.clienteNome}`} ({p.unidades}, entrega {formatDateOnly(p.entrega + "T12:00:00.000Z").slice(0, 5)})
                </span>
              ))}
            </p>
          </li>
        ))}
      </ul>
    </article>
  );
}
