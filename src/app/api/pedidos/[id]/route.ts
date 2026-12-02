import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRoute, parseId, readJson } from "@/lib/api";
import { deletePedido, updatePedido, updatePedidoStatus } from "@/lib/db";
import { pedidoUpdateSchema } from "@/lib/pedido-schema";

const patchSchema = z.object({
  status: z.enum(["ABERTO", "EM_PRODUCAO", "PRONTO", "ENTREGUE", "CANCELADO"]),
});

/** Edita os dados do pedido (e os itens, se ainda não foram para a produção). */
export const PUT = apiRoute<{ id: string }>({}, async (request, { params }) => {
  const id = parseId(params.id);
  const data = await readJson(request, pedidoUpdateSchema);
  return NextResponse.json(await updatePedido(id, data));
});

/** Muda só o status (ex.: marcar como entregue). */
export const PATCH = apiRoute<{ id: string }>({}, async (request, { params }) => {
  const id = parseId(params.id);
  const { status } = await readJson(request, patchSchema);
  return NextResponse.json(await updatePedidoStatus(id, status));
});

export const DELETE = apiRoute<{ id: string }>({}, async (_request, { params }) => {
  await deletePedido(parseId(params.id));
  return NextResponse.json({ ok: true });
});
