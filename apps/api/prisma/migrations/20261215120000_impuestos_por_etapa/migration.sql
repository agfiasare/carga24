-- Impuestos por plataforma y por etapa (reunión con el cliente del 09/12):
--   carga: los del banco sobre lo transferido, que se descuentan al recibir la transferencia;
--   extracción: los del banco sobre lo que se le transfiere al jugador, y la comisión de retiro
--   (antes global, ahora de cada plataforma); rendición: los de la comisión (ya estaban).
-- Idempotente: se puede volver a correr si falló a mitad de camino.

ALTER TABLE "plataformas" ADD COLUMN IF NOT EXISTS "impuestos_carga" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "plataformas" ADD COLUMN IF NOT EXISTS "impuestos_extraccion" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "plataformas" ADD COLUMN IF NOT EXISTS "comision_retiro_pb" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "plataformas" ADD COLUMN IF NOT EXISTS "retiro_dias_sin_carga" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "pedidos" ADD COLUMN IF NOT EXISTS "impuestos_operacion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "pedidos" ADD COLUMN IF NOT EXISTS "impuestos_detalle" JSONB NOT NULL DEFAULT '[]';

ALTER TABLE "turnos" ADD COLUMN IF NOT EXISTS "impuestos_cargas" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "turnos" ADD COLUMN IF NOT EXISTS "impuestos_extracciones" INTEGER NOT NULL DEFAULT 0;

-- La comisión de retiro global pasa a cada plataforma (con el mismo valor) y se borra de la configuración.
UPDATE "plataformas" p SET
  "comision_retiro_pb" = COALESCE((SELECT CASE WHEN jsonb_typeof(c."valor") = 'number' THEN (c."valor")::text::int END FROM "configuracion" c WHERE c."clave" = 'retiro.comision_pb'), p."comision_retiro_pb"),
  "retiro_dias_sin_carga" = COALESCE((SELECT CASE WHEN jsonb_typeof(c."valor") = 'number' THEN (c."valor")::text::int END FROM "configuracion" c WHERE c."clave" = 'retiro.dias_sin_carga'), p."retiro_dias_sin_carga")
WHERE EXISTS (SELECT 1 FROM "configuracion" c WHERE c."clave" IN ('retiro.comision_pb', 'retiro.dias_sin_carga'));
DELETE FROM "configuracion" WHERE "clave" IN ('retiro.comision_pb', 'retiro.dias_sin_carga');

-- Palpitos: el banco descuenta 2,5 % y 0,6 % de cada transferencia (3,1 %; el descuento al jugador es 3 %
-- y el 0,1 % lo pone la agencia). Solo si todavía no tiene impuestos de carga. Rige para las cargas nuevas:
-- las anteriores no se tocan (esos impuestos ya se cargaron a mano en la caja).
UPDATE "plataformas"
SET "impuestos_carga" = '[{"nombre": "Impuesto 2,5 %", "pb": 250}, {"nombre": "Impuesto 0,6 %", "pb": 60}]'
WHERE lower("nombre") LIKE '%palpitos%' AND "impuestos_carga" = '[]'::jsonb;

-- Impuestos de la liquidación: por ahora ninguno.
INSERT INTO "configuracion" ("clave", "valor", "actualizado_en")
VALUES ('liquidacion.impuestos', '[]', NOW())
ON CONFLICT ("clave") DO NOTHING;
