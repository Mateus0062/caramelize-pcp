"use client";

import {
  Ban,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Factory,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useConfirm } from "./ConfirmDialog";
import { useDialogo } from "./useDialogo";
import { mul, soma, sub } from "@/lib/decimal";
import { formatBRL, formatDateOnly, hojeISO, parseDecimal } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/pcp-engine";
import {
  agruparItensParaProducao,
  pedidoAceitaProducao,
  pedidoPendente,
  STATUS_PEDIDO_LABEL,
  sugerirDataProducao,
} from "@/lib/pedidos-engine";
import type {
  FormaComDetalhes,
  PedidoComDetalhes,
  ReceitaComDetalhes,
  StatusPedido,
} from "@/lib/types";

interface PedidosViewProps {
  pedidos: PedidoComDetalhes[];
  receitas: ReceitaComDetalhes[];
  formas: FormaComDetalhes[];
  onRefresh: () => Promise<void>;
  onToast: (msg: string, type?: "success" | "error") => void;
  onNavigate?: (tab: "producao") => void;
}

type Filtro = "PENDENTES" | "TODOS" | "ENTREGUE" | "CANCELADO";

interface ItemForm {
  chave: number;
  receitaId: string;
  formaId: string;
  quantidade: string;
  preco: string;
}

const inputCls = "w-full px-3.5 py-2.5 rounded-xl bg-creme border border-caramelo-200 text-sm";
const labelCls = "block text-xs font-semibold uppercase tracking-wider text-cacau-suave mb-1.5";

const STATUS_PEDIDO_ESTILO: Record<StatusPedido, string> = {
  ABERTO: "bg-caramelo-100 text-caramelo-800",
  EM_PRODUCAO: "bg-amber-100 text-amber-900",
  PRONTO: "bg-emerald-100 text-emerald-800",
  ENTREGUE: "bg-sky-100 text-sky-800",
  CANCELADO: "bg-stone-200 text-stone-700",
};

function StatusPedidoBadge({ status }: { status: StatusPedido }) {
  return (
    <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${STATUS_PEDIDO_ESTILO[status]}`}>
      {STATUS_PEDIDO_LABEL[status]}
    </span>
  );
}

/** Dias entre hoje e a data de entrega (datas de calendário). */
function diasAte(dataEntregaISO: string, hoje: string): number {
  const a = Date.parse(`${hoje}T12:00:00.000Z`);
  const b = Date.parse(`${dataEntregaISO.slice(0, 10)}T12:00:00.000Z`);
  return Math.round((b - a) / 86_400_000);
}

function textoPrazo(dias: number): { texto: string; cls: string } {
  if (dias < 0) return { texto: `atrasado ${-dias} dia(s)`, cls: "bg-red-100 text-red-700" };
  if (dias === 0) return { texto: "entrega hoje", cls: "bg-red-100 text-red-700" };
  if (dias === 1) return { texto: "entrega amanhã", cls: "bg-amber-100 text-amber-900" };
  if (dias <= 3) return { texto: `em ${dias} dias`, cls: "bg-amber-100 text-amber-900" };
  return { texto: `em ${dias} dias`, cls: "bg-caramelo-50 text-caramelo-800" };
}

/** Valor em R$ no formato que ela digita nos campos (ex.: 9,03). */
function paraCampo(valor: number): string {
  return valor.toFixed(2).replace(".", ",");
}

let proximaChave = 1;

export function PedidosView({ pedidos, receitas, formas, onRefresh, onToast, onNavigate }: PedidosViewProps) {
  const confirmar = useConfirm();
  const hoje = hojeISO();

  const [filtro, setFiltro] = useState<Filtro>("PENDENTES");
  const [busca, setBusca] = useState("");
  const [selecionados, setSelecionados] = useState<Set<number>>(new Set());
  const [busyId, setBusyId] = useState<number | null>(null);

  // Modal de pedido (novo/editar)
  const [modalOpen, setModalOpen] = useState(false);
  const [editando, setEditando] = useState<PedidoComDetalhes | null>(null);
  const [clienteNome, setClienteNome] = useState("");
  const [clienteTelefone, setClienteTelefone] = useState("");
  const [dataEntrega, setDataEntrega] = useState(hoje);
  const [valorPago, setValorPago] = useState("");
  const [observacao, setObservacao] = useState("");
  const [itens, setItens] = useState<ItemForm[]>([]);
  const [saving, setSaving] = useState(false);
  const pedidoDialogoRef = useDialogo<HTMLDivElement>(modalOpen, () => setModalOpen(false));

  // Modal de geração de ordens
  const [gerarOpen, setGerarOpen] = useState(false);
  const [dataProducao, setDataProducao] = useState(hoje);
  const [gerando, setGerando] = useState(false);
  const gerarDialogoRef = useDialogo<HTMLDivElement>(gerarOpen, () => setGerarOpen(false));

  const itensTravados = editando?.itensTravados ?? false;

  // ---------------------------------------------------------------- listas
  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return pedidos.filter((p) => {
      if (filtro === "PENDENTES" && !pedidoPendente(p.status)) return false;
      if (filtro === "ENTREGUE" && p.status !== "ENTREGUE") return false;
      if (filtro === "CANCELADO" && p.status !== "CANCELADO") return false;
      if (!termo) return true;
      return (
        p.clienteNome.toLowerCase().includes(termo) ||
        (p.clienteTelefone ?? "").includes(termo) ||
        String(p.id) === termo.replace("#", "")
      );
    });
  }, [pedidos, filtro, busca]);

  const podeIrParaProducao = (p: PedidoComDetalhes) =>
    pedidoAceitaProducao(p.status) && p.itens.some((i) => i.aguardandoOrdem);

  const resumo = useMemo(() => {
    const pendentes = pedidos.filter((p) => pedidoPendente(p.status));
    const aguardando = pendentes
      .filter((p) => pedidoAceitaProducao(p.status))
      .flatMap((p) => p.itens.filter((i) => i.aguardandoOrdem));
    const proxima = pendentes.find((p) => p.status !== "PRONTO") ?? pendentes[0];
    return {
      pendentes: pendentes.length,
      unidadesAguardando: aguardando.reduce((acc, i) => acc + i.quantidade, 0),
      aReceber: soma(pendentes.map((p) => p.saldoReceber), 2),
      faturamento: soma(pendentes.map((p) => p.valorTotal), 2),
      proxima,
    };
  }, [pedidos]);

  const gruposSelecionados = useMemo(
    () => agruparItensParaProducao(pedidos, [...selecionados]),
    [pedidos, selecionados],
  );
  const pedidosDosGrupos = useMemo(
    () => [...new Set(gruposSelecionados.flatMap((g) => g.pedidoIds))],
    [gruposSelecionados],
  );

  // ---------------------------------------------------------------- formulário
  const precoSugerido = (receitaId: string, formaId: string): string => {
    const rec = receitas.find((r) => String(r.id) === receitaId);
    const sim = rec?.simulacaoFormas.find((s) => String(s.formaId) === formaId);
    return sim ? paraCampo(sim.precoSugeridoUnitario) : "";
  };

  const novoItem = (): ItemForm => {
    const receitaId = receitas[0] ? String(receitas[0].id) : "";
    const formaId = formas[0] ? String(formas[0].id) : "";
    return { chave: proximaChave++, receitaId, formaId, quantidade: "1", preco: precoSugerido(receitaId, formaId) };
  };

  const openCreate = () => {
    setEditando(null);
    setClienteNome("");
    setClienteTelefone("");
    setDataEntrega(hoje);
    setValorPago("");
    setObservacao("");
    setItens([novoItem()]);
    setModalOpen(true);
  };

  const openEdit = (p: PedidoComDetalhes) => {
    setEditando(p);
    setClienteNome(p.clienteNome);
    setClienteTelefone(p.clienteTelefone ?? "");
    setDataEntrega(p.dataEntrega.slice(0, 10));
    setValorPago(p.valorPago ? paraCampo(p.valorPago) : "");
    setObservacao(p.observacao ?? "");
    setItens(
      p.itens.map((i) => ({
        chave: proximaChave++,
        receitaId: String(i.receitaId),
        formaId: String(i.formaId),
        quantidade: String(i.quantidade),
        preco: paraCampo(i.precoUnitario),
      })),
    );
    setModalOpen(true);
  };

  const alterarItem = (chave: number, campo: "receitaId" | "formaId" | "quantidade" | "preco", valor: string) => {
    setItens((prev) =>
      prev.map((it) => {
        if (it.chave !== chave) return it;
        const novo = { ...it, [campo]: valor };
        if (campo === "receitaId" || campo === "formaId") {
          const sugerido = precoSugerido(novo.receitaId, novo.formaId);
          if (sugerido) novo.preco = sugerido;
        }
        return novo;
      }),
    );
  };

  const totalForm = soma(
    itens.map((it) => {
      const preco = parseDecimal(it.preco);
      const qtd = Number(it.quantidade);
      return Number.isFinite(preco) && qtd > 0 ? mul(preco, qtd, 2) : 0;
    }),
    2,
  );
  const pagoForm = parseDecimal(valorPago) || 0;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itensTravados && itens.length === 0) {
      onToast("Adicione pelo menos um item ao pedido.", "error");
      return;
    }
    const precoInvalido = itens.some((it) => it.preco.trim() !== "" && !Number.isFinite(parseDecimal(it.preco)));
    if (precoInvalido || (valorPago.trim() !== "" && !Number.isFinite(parseDecimal(valorPago)))) {
      onToast("Confira os valores em R$: use números como 25,00.", "error");
      return;
    }
    setSaving(true);
    try {
      const corpo = {
        clienteNome: clienteNome.trim(),
        clienteTelefone: clienteTelefone.trim() || null,
        dataEntrega,
        valorPago: pagoForm,
        observacao: observacao.trim() || null,
        ...(itensTravados
          ? {}
          : {
              itens: itens.map((it) => ({
                receitaId: Number(it.receitaId),
                formaId: Number(it.formaId),
                quantidade: Number(it.quantidade),
                precoUnitario: it.preco.trim() ? parseDecimal(it.preco) : 0,
              })),
            }),
      };
      const res = await fetch(editando ? `/api/pedidos/${editando.id}` : "/api/pedidos", {
        method: editando ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Erro ao salvar pedido");
      onToast(editando ? "Pedido atualizado!" : "Pedido anotado!");
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao salvar pedido", "error");
    } finally {
      setSaving(false);
    }
  };

  // ---------------------------------------------------------------- ações
  const mudarStatus = async (p: PedidoComDetalhes, status: StatusPedido) => {
    if (busyId !== null) return;
    if (status === "CANCELADO") {
      const ok = await confirmar({
        titulo: `Cancelar o pedido #${p.id}`,
        mensagem: p.itensTravados
          ? "Este pedido já tem ordens de produção. Elas continuam na aba Produção: cancele-as lá se não forem mais necessárias."
          : "Você poderá reabrir o pedido depois.",
        textoConfirmar: "Cancelar pedido",
        perigo: true,
      });
      if (!ok) return;
    }
    if (status === "ENTREGUE" && p.saldoReceber > 0) {
      const ok = await confirmar({
        titulo: "Ainda há saldo a receber",
        mensagem: `Faltam ${formatBRL(p.saldoReceber)} para quitar o pedido de ${p.clienteNome}. Marcar como entregue mesmo assim?`,
        textoConfirmar: "Marcar entregue",
      });
      if (!ok) return;
    }
    setBusyId(p.id);
    try {
      const res = await fetch(`/api/pedidos/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Erro ao atualizar pedido");
      onToast(`Pedido #${p.id}: ${STATUS_PEDIDO_LABEL[status].toLowerCase()}.`);
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao atualizar pedido", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (p: PedidoComDetalhes) => {
    const ok = await confirmar({
      titulo: "Excluir pedido",
      mensagem: `Excluir o pedido #${p.id} de ${p.clienteNome}? Esta ação não pode ser desfeita.${
        p.itensTravados ? " As ordens de produção já geradas continuam na aba Produção." : ""
      }`,
      textoConfirmar: "Excluir",
      perigo: true,
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/pedidos/${p.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Erro ao excluir pedido");
      setSelecionados((prev) => {
        const n = new Set(prev);
        n.delete(p.id);
        return n;
      });
      onToast("Pedido excluído.");
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao excluir pedido", "error");
    }
  };

  const alternarSelecao = (id: number) =>
    setSelecionados((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const selecionarTodosAguardando = () =>
    setSelecionados(new Set(pedidos.filter(podeIrParaProducao).map((p) => p.id)));

  const abrirGerar = () => {
    if (gruposSelecionados.length === 0) {
      onToast("Selecione pedidos com itens aguardando produção.", "error");
      return;
    }
    const primeira = gruposSelecionados
      .map((g) => g.primeiraEntrega)
      .sort()[0];
    setDataProducao(sugerirDataProducao(primeira, hoje));
    setGerarOpen(true);
  };

  const handleGerar = async () => {
    setGerando(true);
    try {
      const res = await fetch("/api/pedidos/gerar-ordens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pedidoIds: pedidosDosGrupos, dataPrevista: dataProducao }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Erro ao gerar ordens");
      const qtd = Array.isArray(data) ? data.length : 0;
      onToast(`${qtd} ordem(ns) de produção criada(s) a partir dos pedidos!`);
      setGerarOpen(false);
      setSelecionados(new Set());
      await onRefresh();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Erro ao gerar ordens", "error");
    } finally {
      setGerando(false);
    }
  };

  // ---------------------------------------------------------------- render
  const filtros: Array<{ id: Filtro; label: string }> = [
    { id: "PENDENTES", label: "A entregar" },
    { id: "TODOS", label: "Todos" },
    { id: "ENTREGUE", label: "Entregues" },
    { id: "CANCELADO", label: "Cancelados" },
  ];

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-caramelo-600 font-semibold">Encomendas</p>
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-cacau mt-1">Pedidos de Clientes</h2>
          <p className="text-sm text-cacau-suave mt-1">
            Anote cada encomenda com data de entrega e pagamento. Depois, selecione os pedidos e gere as ordens de produção de uma vez.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          disabled={receitas.length === 0 || formas.length === 0}
          title={receitas.length === 0 || formas.length === 0 ? "Cadastre receitas e formas antes" : undefined}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-caramelo-600 text-sm font-semibold text-creme-claro hover:bg-caramelo-700 transition shadow-sm cursor-pointer self-start sm:self-auto disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Novo Pedido
        </button>
      </div>

      {/* Resumo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-creme-claro p-4 border border-caramelo-200/70">
          <p className="text-[11px] uppercase tracking-wider text-cacau-suave font-semibold">Pedidos a entregar</p>
          <p className="font-display text-2xl font-semibold text-cacau mt-1">{resumo.pendentes}</p>
        </div>
        <div className="rounded-2xl bg-creme-claro p-4 border border-caramelo-200/70">
          <p className="text-[11px] uppercase tracking-wider text-cacau-suave font-semibold">Unidades sem ordem</p>
          <p className="font-display text-2xl font-semibold text-amber-800 mt-1">{resumo.unidadesAguardando}</p>
        </div>
        <div className="rounded-2xl bg-creme-claro p-4 border border-caramelo-200/70">
          <p className="text-[11px] uppercase tracking-wider text-cacau-suave font-semibold">A receber</p>
          <p className="font-display text-2xl font-semibold text-caramelo-700 mt-1">{formatBRL(resumo.aReceber)}</p>
          <p className="text-[11px] text-cacau-suave">de {formatBRL(resumo.faturamento)} em pedidos</p>
        </div>
        <div className="rounded-2xl bg-creme-claro p-4 border border-caramelo-200/70">
          <p className="text-[11px] uppercase tracking-wider text-cacau-suave font-semibold">Próxima entrega</p>
          {resumo.proxima ? (
            <>
              <p className="font-display text-2xl font-semibold text-cacau mt-1">
                {formatDateOnly(resumo.proxima.dataEntrega).slice(0, 5)}
              </p>
              <p className="text-[11px] text-cacau-suave truncate">{resumo.proxima.clienteNome}</p>
            </>
          ) : (
            <p className="font-display text-2xl font-semibold text-cacau mt-1">—</p>
          )}
        </div>
      </div>

      {/* Filtros + busca + ação em lote */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {filtros.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filtro === f.id}
              onClick={() => setFiltro(f.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                filtro === f.id
                  ? "bg-cacau text-creme-claro border-cacau"
                  : "bg-creme-claro text-cacau border-caramelo-200 hover:bg-caramelo-50"
              }`}
            >
              {f.label}
            </button>
          ))}
          <div className="relative">
            <Search className="h-4 w-4 text-cacau-suave absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar cliente, telefone ou #"
              aria-label="Buscar pedidos"
              className="pl-9 pr-3 py-1.5 rounded-full bg-creme-claro border border-caramelo-200 text-sm w-60"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={selecionarTodosAguardando}
            className="px-3.5 py-2 rounded-xl border border-caramelo-200 bg-creme-claro text-xs font-semibold text-cacau hover:bg-caramelo-50 cursor-pointer"
          >
            Selecionar todos sem ordem
          </button>
          <button
            type="button"
            onClick={abrirGerar}
            disabled={gruposSelecionados.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 text-xs font-semibold text-white hover:bg-amber-700 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Factory className="h-4 w-4" aria-hidden="true" />
            Gerar ordens de produção{pedidosDosGrupos.length > 0 ? ` (${pedidosDosGrupos.length})` : ""}
          </button>
        </div>
      </div>

      {/* Lista */}
      {visiveis.length === 0 ? (
        <div className="bg-creme-claro rounded-3xl border border-caramelo-200/70 p-10 text-center">
          <ShoppingBag className="h-10 w-10 text-caramelo-500 mx-auto" />
          <h3 className="font-display text-xl font-semibold text-cacau mt-3">
            {pedidos.length === 0 ? "Nenhum pedido anotado" : "Nenhum pedido neste filtro"}
          </h3>
          <p className="text-sm text-cacau-suave mt-1">
            {pedidos.length === 0
              ? "Clique em “Novo Pedido” para anotar a primeira encomenda."
              : "Troque o filtro ou a busca para ver outros pedidos."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visiveis.map((p) => {
            const dias = diasAte(p.dataEntrega, hoje);
            const prazo = pedidoPendente(p.status) ? textoPrazo(dias) : null;
            const selecionavel = podeIrParaProducao(p);
            const busy = busyId === p.id;
            return (
              <article
                key={p.id}
                className={`bg-creme-claro rounded-3xl border p-5 shadow-xs space-y-4 ${
                  selecionados.has(p.id) ? "border-amber-400 ring-2 ring-amber-200" : "border-caramelo-200/70"
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    {selecionavel ? (
                      <input
                        type="checkbox"
                        checked={selecionados.has(p.id)}
                        onChange={() => alternarSelecao(p.id)}
                        aria-label={`Selecionar pedido #${p.id} para produção`}
                        className="mt-1.5 h-4 w-4 accent-amber-600 cursor-pointer"
                      />
                    ) : (
                      <span className="w-4 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold uppercase tracking-wider text-caramelo-700">Pedido #{p.id}</span>
                        <StatusPedidoBadge status={p.status} />
                        <span className="inline-flex items-center gap-1 text-xs text-cacau-suave">
                          <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                          Entrega {formatDateOnly(p.dataEntrega)}
                        </span>
                        {prazo && (
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${prazo.cls}`}>
                            {prazo.texto}
                          </span>
                        )}
                      </div>
                      <h3 className="font-display text-xl font-semibold text-cacau mt-1 truncate">{p.clienteNome}</h3>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-cacau-suave mt-0.5">
                        {p.clienteTelefone && (
                          <a
                            href={`tel:${p.clienteTelefone.replace(/[^\d+]/g, "")}`}
                            className="inline-flex items-center gap-1 hover:text-caramelo-700"
                          >
                            <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                            {p.clienteTelefone}
                          </a>
                        )}
                        {p.observacao && <span>{p.observacao}</span>}
                      </div>
                    </div>
                  </div>

                  {/* Ações */}
                  <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                    {(p.status === "ABERTO" || p.status === "EM_PRODUCAO") && (
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => mudarStatus(p, "PRONTO")}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-semibold hover:bg-emerald-200 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Pronto
                      </button>
                    )}
                    {pedidoPendente(p.status) && (
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => mudarStatus(p, "ENTREGUE")}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700 cursor-pointer disabled:opacity-50"
                      >
                        <Truck className="h-3.5 w-3.5" />
                        {busy ? "Salvando..." : "Entregue"}
                      </button>
                    )}
                    {(p.status === "ENTREGUE" || p.status === "CANCELADO" || p.status === "PRONTO") && (
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => mudarStatus(p, p.itensTravados ? "EM_PRODUCAO" : "ABERTO")}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-caramelo-200 text-cacau text-xs font-semibold hover:bg-caramelo-50 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reabrir
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="p-2 rounded-xl border border-caramelo-200 text-cacau-suave hover:bg-caramelo-100 hover:text-cacau cursor-pointer"
                      title="Editar pedido"
                      aria-label={`Editar pedido #${p.id}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    {pedidoPendente(p.status) && (
                      <button
                        type="button"
                        disabled={busyId !== null}
                        onClick={() => mudarStatus(p, "CANCELADO")}
                        className="p-2 rounded-xl border border-caramelo-200 text-cacau-suave hover:bg-stone-100 cursor-pointer disabled:opacity-50"
                        title="Cancelar pedido"
                        aria-label={`Cancelar pedido #${p.id}`}
                      >
                        <Ban className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(p)}
                      className="p-2 rounded-xl border border-caramelo-200 text-cacau-suave hover:bg-red-100 hover:text-red-700 cursor-pointer"
                      title="Excluir pedido"
                      aria-label={`Excluir pedido #${p.id}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Itens */}
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead>
                      <tr className="text-left text-xs text-cacau-suave border-b border-caramelo-100">
                        <th className="py-2 pr-3">Item</th>
                        <th className="py-2 pr-3">Qtd.</th>
                        <th className="py-2 pr-3">Preço un.</th>
                        <th className="py-2 pr-3">Produção</th>
                        <th className="py-2 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-caramelo-100/70">
                      {p.itens.map((i) => (
                        <tr key={i.id}>
                          <td className="py-2 pr-3 font-medium text-cacau">
                            {i.receitaNome} — {i.formaNome}
                          </td>
                          <td className="py-2 pr-3 font-semibold text-cacau">{i.quantidade}</td>
                          <td className="py-2 pr-3 text-cacau-suave">{formatBRL(i.precoUnitario)}</td>
                          <td className="py-2 pr-3">
                            {i.ordemProducaoId && i.ordemStatus && i.ordemStatus !== "CANCELADA" ? (
                              <button
                                type="button"
                                onClick={() => onNavigate?.("producao")}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-caramelo-100 text-caramelo-800 hover:bg-caramelo-200 cursor-pointer"
                                title="Ver na aba Produção"
                              >
                                <ClipboardList className="h-3 w-3" aria-hidden="true" />
                                OP #{i.ordemProducaoId} · {STATUS_LABEL[i.ordemStatus]}
                              </button>
                            ) : (
                              <span className="text-[11px] font-semibold text-amber-800">Sem ordem</span>
                            )}
                          </td>
                          <td className="py-2 text-right font-medium text-cacau">{formatBRL(i.subtotal)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagamento */}
                <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-1 pt-3 border-t border-caramelo-200/60 text-sm">
                  <span className="text-cacau-suave">
                    Total <strong className="text-cacau">{formatBRL(p.valorTotal)}</strong>
                  </span>
                  <span className="text-cacau-suave">
                    Pago <strong className="text-emerald-700">{formatBRL(p.valorPago)}</strong>
                  </span>
                  <span className="text-cacau-suave">
                    {p.saldoReceber > 0 ? (
                      <>
                        Falta receber <strong className="text-red-700">{formatBRL(p.saldoReceber)}</strong>
                      </>
                    ) : (
                      <strong className="text-emerald-700">Quitado</strong>
                    )}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal: novo / editar pedido */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-cacau/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            ref={pedidoDialogoRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pedido-modal-titulo"
            className="bg-creme-claro rounded-3xl border border-caramelo-200 max-w-3xl w-full p-6 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-4 border-b border-caramelo-200/70">
              <h3 id="pedido-modal-titulo" className="font-display text-2xl font-semibold text-cacau">
                {editando ? `Editar Pedido #${editando.id}` : "Novo Pedido"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-xl text-cacau-suave hover:bg-caramelo-100 cursor-pointer"
                aria-label="Fechar"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="pedido-cliente" className={labelCls}>Cliente *</label>
                  <input
                    id="pedido-cliente"
                    required
                    maxLength={100}
                    value={clienteNome}
                    onChange={(e) => setClienteNome(e.target.value)}
                    placeholder="Ex.: Maria Silva"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="pedido-telefone" className={labelCls}>Telefone / WhatsApp</label>
                  <input
                    id="pedido-telefone"
                    type="tel"
                    maxLength={30}
                    value={clienteTelefone}
                    onChange={(e) => setClienteTelefone(e.target.value)}
                    placeholder="(11) 99999-9999"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="pedido-entrega" className={labelCls}>Data de entrega *</label>
                  <input
                    id="pedido-entrega"
                    type="date"
                    required
                    value={dataEntrega}
                    onChange={(e) => setDataEntrega(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="pedido-observacao" className={labelCls}>Observação</label>
                  <input
                    id="pedido-observacao"
                    maxLength={255}
                    value={observacao}
                    onChange={(e) => setObservacao(e.target.value)}
                    placeholder="Ex.: retirar às 18h, sem calda extra"
                    className={inputCls}
                  />
                </div>
              </div>

              {/* Itens */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className={labelCls + " mb-0"}>Itens do pedido *</p>
                  {!itensTravados && (
                    <button
                      type="button"
                      onClick={() => setItens((prev) => [...prev, novoItem()])}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-caramelo-300 text-xs font-semibold text-cacau hover:bg-caramelo-50 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" /> Adicionar item
                    </button>
                  )}
                </div>
                {itensTravados && (
                  <p className="text-xs rounded-xl bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
                    Os itens já foram para a produção e não podem ser alterados aqui. Para mudá-los, cancele ou exclua as ordens na aba Produção.
                  </p>
                )}
                {itens.map((it, idx) => (
                  <div
                    key={it.chave}
                    className="grid grid-cols-2 sm:grid-cols-[1.4fr_1.2fr_0.6fr_0.8fr_auto] gap-2 items-end rounded-2xl bg-creme p-3 border border-caramelo-100"
                  >
                    <div className="col-span-2 sm:col-span-1">
                      <label htmlFor={`item-receita-${it.chave}`} className="block text-[11px] text-cacau-suave mb-1">
                        Receita
                      </label>
                      <select
                        id={`item-receita-${it.chave}`}
                        required
                        disabled={itensTravados}
                        value={it.receitaId}
                        onChange={(e) => alterarItem(it.chave, "receitaId", e.target.value)}
                        className={inputCls + " py-2"}
                      >
                        <option value="">Selecione...</option>
                        {receitas.map((r) => (
                          <option key={r.id} value={String(r.id)}>{r.nome}</option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <label htmlFor={`item-forma-${it.chave}`} className="block text-[11px] text-cacau-suave mb-1">
                        Forma / tamanho
                      </label>
                      <select
                        id={`item-forma-${it.chave}`}
                        required
                        disabled={itensTravados}
                        value={it.formaId}
                        onChange={(e) => alterarItem(it.chave, "formaId", e.target.value)}
                        className={inputCls + " py-2"}
                      >
                        <option value="">Selecione...</option>
                        {formas.map((f) => (
                          <option key={f.id} value={String(f.id)}>{f.nome} ({f.volumeMl}ml)</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`item-qtd-${it.chave}`} className="block text-[11px] text-cacau-suave mb-1">
                        Qtd.
                      </label>
                      <input
                        id={`item-qtd-${it.chave}`}
                        type="number"
                        min="1"
                        step="1"
                        required
                        disabled={itensTravados}
                        value={it.quantidade}
                        onChange={(e) => alterarItem(it.chave, "quantidade", e.target.value)}
                        className={inputCls + " py-2"}
                      />
                    </div>
                    <div>
                      <label htmlFor={`item-preco-${it.chave}`} className="block text-[11px] text-cacau-suave mb-1">
                        Preço un. (R$)
                      </label>
                      <input
                        id={`item-preco-${it.chave}`}
                        inputMode="decimal"
                        disabled={itensTravados}
                        value={it.preco}
                        onChange={(e) => alterarItem(it.chave, "preco", e.target.value)}
                        placeholder="0,00"
                        className={inputCls + " py-2"}
                      />
                    </div>
                    {!itensTravados && (
                      <button
                        type="button"
                        onClick={() => setItens((prev) => prev.filter((x) => x.chave !== it.chave))}
                        disabled={itens.length === 1}
                        className="p-2 mb-0.5 rounded-xl border border-caramelo-200 text-cacau-suave hover:bg-red-100 hover:text-red-700 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed justify-self-end"
                        aria-label={`Remover item ${idx + 1}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
                <p className="text-[11px] text-cacau-suave">
                  O preço é preenchido com o sugerido pela receita (margem de lucro); ajuste se combinou outro valor.
                </p>
              </div>

              {/* Pagamento */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end rounded-2xl bg-caramelo-50/90 border border-caramelo-200 p-4">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-cacau-suave font-semibold">Total do pedido</p>
                  <p className="font-display text-2xl font-semibold text-caramelo-700">{formatBRL(totalForm)}</p>
                </div>
                <div>
                  <label htmlFor="pedido-pago" className={labelCls}>Valor já pago / sinal (R$)</label>
                  <div className="flex gap-2">
                    <input
                      id="pedido-pago"
                      inputMode="decimal"
                      value={valorPago}
                      onChange={(e) => setValorPago(e.target.value)}
                      placeholder="0,00"
                      className={inputCls}
                    />
                    <button
                      type="button"
                      onClick={() => setValorPago(paraCampo(totalForm))}
                      className="px-3 rounded-xl border border-caramelo-300 text-xs font-semibold text-cacau hover:bg-caramelo-100 cursor-pointer shrink-0"
                    >
                      Pago total
                    </button>
                  </div>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-cacau-suave font-semibold">Falta receber</p>
                  <p className="font-display text-2xl font-semibold text-cacau">
                    {formatBRL(Math.max(0, sub(totalForm, pagoForm, 2)))}
                  </p>
                </div>
              </div>

              <div className="flex justify-end gap-2.5 pt-3 border-t border-caramelo-200/70">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-caramelo-200 text-sm font-semibold text-cacau hover:bg-caramelo-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-caramelo-600 text-sm font-semibold text-creme-claro hover:bg-caramelo-700 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? "Salvando..." : editando ? "Salvar alterações" : "Anotar pedido"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: gerar ordens */}
      {gerarOpen && (
        <div className="fixed inset-0 z-50 bg-cacau/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            ref={gerarDialogoRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="gerar-modal-titulo"
            className="bg-creme-claro rounded-3xl border border-caramelo-200 max-w-xl w-full p-6 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-4 border-b border-caramelo-200/70">
              <h3 id="gerar-modal-titulo" className="font-display text-2xl font-semibold text-cacau">
                Gerar ordens de produção
              </h3>
              <button
                type="button"
                onClick={() => setGerarOpen(false)}
                className="p-1.5 rounded-xl text-cacau-suave hover:bg-caramelo-100 cursor-pointer"
                aria-label="Fechar"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-5 space-y-4">
              <p className="text-sm text-cacau-suave">
                Os itens sem ordem de {pedidosDosGrupos.length} pedido(s) foram somados por receita e tamanho. Será criada uma ordem para cada linha:
              </p>
              <ul className="space-y-2">
                {gruposSelecionados.map((g) => (
                  <li
                    key={`${g.receitaId}-${g.formaId}`}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-creme border border-caramelo-100 px-4 py-2.5"
                  >
                    <div>
                      <p className="text-sm font-semibold text-cacau">
                        {g.quantidade}× {g.formaNome} — {g.receitaNome}
                      </p>
                      <p className="text-[11px] text-cacau-suave">
                        Pedidos {g.pedidoIds.map((id) => `#${id}`).join(", ")} · 1ª entrega {formatDateOnly(g.primeiraEntrega)}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-caramelo-700 shrink-0">{formatBRL(g.valorTotal)}</span>
                  </li>
                ))}
              </ul>
              <div>
                <label htmlFor="gerar-data" className={labelCls}>Data prevista da produção</label>
                <input
                  id="gerar-data"
                  type="date"
                  value={dataProducao}
                  onChange={(e) => setDataProducao(e.target.value)}
                  className={inputCls}
                />
                <p className="text-[11px] text-cacau-suave mt-1">
                  Sugestão: um dia antes da primeira entrega, para o pudim gelar.
                </p>
              </div>
              <div className="flex justify-end gap-2.5 pt-3 border-t border-caramelo-200/70">
                <button
                  type="button"
                  onClick={() => setGerarOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-caramelo-200 text-sm font-semibold text-cacau hover:bg-caramelo-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleGerar}
                  disabled={gerando}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60 cursor-pointer"
                >
                  <Factory className="h-4 w-4" aria-hidden="true" />
                  {gerando ? "Gerando..." : `Criar ${gruposSelecionados.length} ordem(ns)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
