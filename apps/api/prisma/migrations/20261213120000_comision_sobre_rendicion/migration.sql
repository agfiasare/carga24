-- Reunión con el cliente (09/12): la comisión de la plataforma es un % de lo rendido (neto − extracciones),
-- la plataforma le descuenta impuestos y la paga al rendir. Idempotente: se puede volver a correr si queda a medias.
ALTER TYPE "TipoMovimientoCaja" ADD VALUE IF NOT EXISTS 'comision_plataforma';

ALTER TABLE "plataformas" ADD COLUMN IF NOT EXISTS "impuestos_comision" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "rendiciones" ADD COLUMN IF NOT EXISTS "impuestos_comision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "comision_cobrada" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "arqueos" ADD COLUMN IF NOT EXISTS "comisiones" INTEGER NOT NULL DEFAULT 0;

-- Palpitos: no retiene nada (el 2,5 % y el 0,6 % sobre lo transferido los paga la agencia, cubiertos por el
-- descuento del 3 %); comisión 2,5 % de lo rendido, con PyP 2,3 %, Ingresos Brutos 6,5 % y Provincia 1,5 %.
UPDATE "plataformas" SET "retencion_pb" = 0, "comision_pb" = 250,
  "impuestos_comision" = '[{"nombre":"PyP","pb":230},{"nombre":"Ingresos Brutos","pb":650},{"nombre":"Provincia","pb":150}]'
WHERE "nombre" ILIKE '%palpito%';
UPDATE "pedidos" p SET "impuesto" = 0 FROM "plataformas" pl
WHERE pl."id" = p."plataforma_id" AND pl."nombre" ILIKE '%palpito%' AND p."impuesto" <> 0;

-- Comisión de cada pedido con la regla nueva (en bigint: monto × % se pasa de integer):
-- la carga suma neto × %, la extracción resta las fichas que salieron (lo transferido + la comisión de retiro) × %.
UPDATE "pedidos" p SET "comision_plataforma" = CASE
    WHEN p."tipo" = 'carga' THEN ROUND((p."monto" - p."impuesto")::bigint * pl."comision_pb" / 10000.0)
    ELSE -ROUND((p."monto" + p."ganancia")::bigint * pl."comision_pb" / 10000.0)
  END
FROM "plataformas" pl WHERE pl."id" = p."plataforma_id";
