// Leitura das vendas da planilha "Entradas e Saídas" (Excel) da Caramelize.
//
// Funções puras (sem banco): abrir o .xlsx, achar as abas dos meses, ler as
// ENTRADAS (colunas C..G a partir da linha 11) e transformar cada venda em
// pedido entregue (cliente, data, tamanho, quantidade, valor).
import zlib from "node:zlib";

export const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

/** Categoria da planilha → tamanho, e preço de referência por unidade (para estimar a quantidade). */
export const CATEGORIAS = {
  "pudim mini": { tamanho: "mini", precoRef: 8 },
  "pudim medio": { tamanho: "medio", precoRef: 27 },
  "pudim grande": { tamanho: "grande", precoRef: 47 },
  geladinho: { tamanho: "geladinho", precoRef: 8 },
};

export const normalizar = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

// ---------------------------------------------------------------------------
// .xlsx = zip de XMLs. Leitor mínimo (só o diretório central + deflate).
// ---------------------------------------------------------------------------
export function lerZip(buf) {
  let fim = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      fim = i;
      break;
    }
  }
  if (fim < 0) throw new Error("O arquivo não parece ser um .xlsx (zip) válido.");
  const total = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const arquivos = new Map();
  for (let n = 0; n < total; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("Zip corrompido.");
    const metodo = buf.readUInt16LE(p + 10);
    const tamComp = buf.readUInt32LE(p + 20);
    const lenNome = buf.readUInt16LE(p + 28);
    const lenExtra = buf.readUInt16LE(p + 30);
    const lenComent = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const nome = buf.toString("utf8", p + 46, p + 46 + lenNome);
    const ini = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const dados = buf.subarray(ini, ini + tamComp);
    arquivos.set(nome, () => (metodo === 0 ? dados : zlib.inflateRawSync(dados)).toString("utf8"));
    p += 46 + lenNome + lenExtra + lenComent;
  }
  return (nome) => {
    const ler = arquivos.get(nome);
    if (!ler) throw new Error(`Parte "${nome}" não encontrada no .xlsx.`);
    return ler();
  };
}

const decodificar = (s) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

const serialParaData = (n) => new Date(Date.UTC(1899, 11, 30) + Math.round(Number(n)) * 86400000).toISOString().slice(0, 10);

/** Linhas brutas de ENTRADAS de cada aba de mês. */
export function lerEntradas(buf) {
  const ler = lerZip(buf);
  const compartilhadas = [...ler("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    decodificar([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")),
  );
  const rels = new Map(
    [...ler("xl/_rels/workbook.xml.rels").matchAll(/<Relationship [^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"/g)].map((m) => [m[1], m[2]]),
  );
  const linhas = [];
  for (const m of ler("xl/workbook.xml").matchAll(/<sheet [^>]*?name="([^"]+)"[^>]*?r:id="([^"]+)"/g)) {
    const aba = decodificar(m[1]);
    const mes = MESES.findIndex((x) => normalizar(x) === normalizar(aba));
    if (mes < 0) continue;
    const alvo = rels.get(m[2]);
    if (!alvo) continue;
    const xml = ler(`xl/${alvo.replace(/^\/?xl\//, "")}`);
    for (const row of xml.matchAll(/<row [^>]*?r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
      const r = Number(row[1]);
      if (r < 11) continue;
      const cel = {};
      for (const c of row[2].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        if (!"CDEFG".includes(c[1]) || c[1].length !== 1) continue;
        const v = (c[3] ?? "").match(/<v>([\s\S]*?)<\/v>/)?.[1];
        if (v == null) continue;
        cel[c[1]] = /t="s"/.test(c[2]) ? compartilhadas[Number(v)] : decodificar(v);
      }
      if (!cel.C && !cel.G) continue;
      linhas.push({
        mes,
        aba,
        linha: r,
        nome: String(cel.C ?? "").trim(),
        dataBruta: String(cel.D ?? "").trim(),
        categoria: String(cel.F ?? "").trim(),
        valor: Number(cel.G ?? NaN),
      });
    }
  }
  return linhas;
}

// ---------------------------------------------------------------------------
// Linha bruta → venda
// ---------------------------------------------------------------------------
/** Quantidade escrita no nome: "2x Pudim Ana", "Pudim Festival 7 (10)". */
export function quantidadeDoNome(nome) {
  const m = /^\s*(\d+)\s*x\b/i.exec(nome) ?? /\((\d+)\)\s*$/.exec(nome);
  return m ? Number(m[1]) : null;
}

/** "2x Pudim Ana" → "Ana"; "Pudins Baffs" → "Baffs"; "Pudim Festival 7 (10)" → "Festival 7". */
export function clienteDoNome(nome) {
  const limpo = nome
    .replace(/^\s*\d+\s*x\s*/i, "")
    .replace(/\(\d+\)\s*$/, "")
    .replace(/^(pudim|pudins|geladinhos?)(?=\s|$)\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return limpo || "Cliente da planilha";
}

/**
 * @typedef {object} Venda
 * @property {number} mes
 * @property {string} aba
 * @property {number} linha
 * @property {string} cliente
 * @property {string} data AAAA-MM-DD
 * @property {boolean} dataAproximada
 * @property {"mini" | "medio" | "grande" | "geladinho"} tamanho
 * @property {number} quantidade
 * @property {boolean} quantidadeEstimada
 * @property {boolean} conferir
 * @property {number} valor
 */

/**
 * @param {{ mes: number, aba: string, linha: number, nome: string, dataBruta: string, categoria: string, valor: number }} l
 * @param {number} ano
 * @returns {{ venda?: Venda, ignorada?: string }}
 */
export function interpretarLinha(l, ano) {
  if (l.nome.startsWith("@")) return { ignorada: "rodapé da planilha" };
  const cat = CATEGORIAS[normalizar(l.categoria)];
  if (!cat) return { ignorada: l.categoria ? `categoria "${l.categoria}" não é pudim/geladinho` : "sem categoria" };
  if (!Number.isFinite(l.valor) || l.valor <= 0.01) return { ignorada: "linha de exemplo (valor 0,01) ou sem valor" };

  let data;
  let dataAproximada = false;
  if (/^\d+(\.\d+)?$/.test(l.dataBruta)) {
    data = serialParaData(l.dataBruta);
  } else {
    data = `${ano}-${String(l.mes + 1).padStart(2, "0")}-15`;
    dataAproximada = true;
  }

  const doNome = quantidadeDoNome(l.nome);
  const estimada = Math.max(1, Math.round(l.valor / cat.precoRef));
  const quantidade = doNome ?? estimada;
  const unitario = l.valor / quantidade;
  // Preço por unidade muito longe do normal: vale conferir a quantidade.
  const conferir = doNome != null && Math.abs(unitario - cat.precoRef) / cat.precoRef > 0.5;

  return {
    venda: {
      mes: l.mes,
      aba: l.aba,
      linha: l.linha,
      cliente: clienteDoNome(l.nome),
      data,
      dataAproximada,
      tamanho: cat.tamanho,
      quantidade,
      quantidadeEstimada: doNome == null,
      conferir,
      valor: l.valor,
    },
  };
}

/** Junta as vendas do mesmo cliente no mesmo dia num pedido só. */
export function agruparEmPedidos(vendas) {
  const grupos = new Map();
  for (const v of vendas) {
    const chave = `${normalizar(v.cliente)}|${v.data}`;
    const g = grupos.get(chave) ?? { cliente: v.cliente, data: v.data, dataAproximada: v.dataAproximada, vendas: [] };
    g.vendas.push(v);
    g.dataAproximada ||= v.dataAproximada;
    grupos.set(chave, g);
  }
  return [...grupos.values()]
    .map((g) => ({
      ...g,
      // Marca única para não importar duas vezes a mesma venda.
      marca: `[planilha:${g.vendas[0].aba}:L${Math.min(...g.vendas.map((v) => v.linha))}]`,
      valorTotal: Math.round(g.vendas.reduce((s, v) => s + v.valor, 0) * 100) / 100,
    }))
    .sort((a, b) => a.data.localeCompare(b.data) || a.cliente.localeCompare(b.cliente, "pt-BR"));
}
