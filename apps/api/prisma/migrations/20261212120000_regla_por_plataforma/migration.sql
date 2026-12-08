-- Cada plataforma factura a su manera: retención (incluida o sobre lo cargado) y comisión para la agencia.
ALTER TABLE "plataformas" ADD COLUMN     "comision_pb" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "retencion_incluida" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "retencion_pb" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "pedidos" ADD COLUMN     "comision_plataforma" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "rendiciones" ADD COLUMN     "comision_plataforma" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "retencion" INTEGER NOT NULL DEFAULT 0;

-- El impuesto que estaba en Configuración (uno para todas) pasa a cada plataforma.
UPDATE "plataformas" SET "retencion_pb" = COALESCE((SELECT ("valor" #>> '{}')::int FROM "configuracion" WHERE "clave" = 'comision.impuesto_pb'), 0);
-- Palpitos le paga a la agencia el 3 % del neto (respuesta del cliente del 08/12).
UPDATE "plataformas" SET "comision_pb" = 300 WHERE "nombre" ILIKE '%palpito%';
DELETE FROM "configuracion" WHERE "clave" = 'comision.impuesto_pb';

-- Comisión de la plataforma de las cargas ya hechas (neto = ticket − lo retenido, que ya está guardado).
UPDATE "pedidos" p SET "comision_plataforma" = ROUND((p."monto" - p."impuesto") * pl."comision_pb" / 10000.0)
FROM "plataformas" pl WHERE pl."id" = p."plataforma_id" AND p."tipo" = 'carga';

-- Días de corte de la rendición (0 = domingo … 6 = sábado, a las 00:00): martes y viernes. Vacío = libre.
INSERT INTO "configuracion" ("clave", "valor", "actualizado_en") VALUES ('rendicion.dias_corte', '[2,5]', NOW()) ON CONFLICT ("clave") DO NOTHING;
