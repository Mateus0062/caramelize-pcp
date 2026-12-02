import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRoute, parseId, readJson } from "@/lib/api";
import { deleteOrdemProducao, updateOrdemProducaoStatus } from "@/lib/db";

const patchSchema = z.object({
  status: z.enum(["PLANEJADA", "EM_PRODUCAO", "CONCLUIDA", "CANCELADA"]),
  permitirEstoqueNegativo: z.boolean().optional(),
  // Dados reais da produção (opcionais, informados ao concluir).
  tempoFornoRealMin: z.coerce
    .number()
    .int("Tempo de forno: use um número inteiro")
    .positive("Tempo de forno deve ser maior que zero").max(1_440, "Tempo de forno muito alto (máximo 1440 min)").nullable().optional(),
  quantidadePerdida: z.coerce
    .number()
    .int("Perdas: use um número inteiro")
    .min(0, "Perdas não podem ser negativas")
    .nullable()
    .optional(),
});

export const PATCH = apiRoute<{ id: string }>({}, async (request, { params }) => {
  const id = parseId(params.id);
  const { status, permitirEstoqueNegativo = false, tempoFornoRealMin, quantidadePerdida } = await readJson(
    request,
    patchSchema,
  );
  return NextResponse.json(
    await updateOrdemProducaoStatus(id, status, permitirEstoqueNegativo, { tempoFornoRealMin, quantidadePerdida }),
  );
});

export const DELETE = apiRoute<{ id: string }>({}, async (_request, { params }) => {
  await deleteOrdemProducao(parseId(params.id));
  return NextResponse.json({ ok: true });
});
