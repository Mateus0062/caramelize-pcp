import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRoute, readJson } from "@/lib/api";
import { getPlanejamento, savePlanejamento } from "@/lib/db";

const inteiro = (min: number, max: number, campo: string) =>
  z.coerce
    .number()
    .int(`${campo}: use um número inteiro`)
    .min(min, `${campo}: mínimo ${min}`)
    .max(max, `${campo}: máximo ${max}`);

const schema = z.object({
  config: z.object({
    horasTrabalhoDia: z.coerce
      .number()
      .gt(0, "Horas de trabalho por dia devem ser maiores que zero")
      .max(24, "Um dia tem no máximo 24 horas"),
    minutosExtraFornada: inteiro(0, 600, "Minutos extras por fornada"),
    diasFolga: z.array(z.number().int().min(0).max(6)).max(7),
    arranjosForno: z
      .array(
        z.object({
          itens: z
            .array(
              z.object({
                formaId: z.coerce.number().int().positive(),
                quantidade: inteiro(0, 10_000, "Quantidade na combinação"),
              }),
            )
            .max(20),
        }),
      )
      .max(100, "Máximo de 100 combinações do forno")
      .default([]),
  }),
  capacidades: z
    .array(
      z.object({
        formaId: z.coerce.number().int().positive(),
        usaForno: z.boolean().default(true),
        capacidadeForno: inteiro(1, 10_000, "Pudins por fornada").nullable().default(null),
        tempoFornoMin: inteiro(1, 1_440, "Tempo de forno").nullable().default(null),
        capacidadeGeladeira: inteiro(1, 100_000, "Pudins na geladeira"),
        tempoGeladeiraH: z.coerce
          .number()
          .min(0, "Tempo de geladeira não pode ser negativo")
          .max(240, "Tempo de geladeira muito alto"),
        validadeDias: inteiro(1, 60, "Validade"),
      }),
    )
    .max(200),
});

export const GET = apiRoute({}, async () => NextResponse.json(await getPlanejamento()));

export const PUT = apiRoute({}, async (request) => {
  const data = await readJson(request, schema);
  return NextResponse.json(await savePlanejamento(data));
});
