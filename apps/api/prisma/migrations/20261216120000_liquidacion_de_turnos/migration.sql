-- Liquidación de turnos (reunión del 12/12): los operadores cierran su turno, el cliente liquida los turnos
-- (agrupa los cierres, sin mover plata) y cuando quiere rinde a la plataforma las liquidaciones que elige.
-- Lo que antes se llamaba "liquidación" (sacar plata de la caja) pasa a ser "retiro del dueño".
-- Idempotente: se puede volver a correr si falló a mitad de camino.

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'TipoMovimientoCaja' AND e.enumlabel = 'liquidacion') THEN
    ALTER TYPE "TipoMovimientoCaja" RENAME VALUE 'liquidacion' TO 'retiro_dueno';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "liquidaciones_turnos" (
    "id" TEXT NOT NULL,
    "desde" TIMESTAMP(3) NOT NULL,
    "hasta" TIMESTAMP(3) NOT NULL,
    "cantidad_turnos" INTEGER NOT NULL DEFAULT 0,
    "cantidad_sin_turno" INTEGER NOT NULL DEFAULT 0,
    "resultado" INTEGER NOT NULL DEFAULT 0,
    "cargas_netas" INTEGER NOT NULL DEFAULT 0,
    "retiros_fichas" INTEGER NOT NULL DEFAULT 0,
    "retencion" INTEGER NOT NULL DEFAULT 0,
    "comision_plataforma" INTEGER NOT NULL DEFAULT 0,
    "impuestos_comision" INTEGER NOT NULL DEFAULT 0,
    "comision_neta" INTEGER NOT NULL DEFAULT 0,
    "nota" TEXT,
    "rendicion_id" TEXT,
    "creado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "liquidaciones_turnos_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "liquidaciones_turnos_creado_en_idx" ON "liquidaciones_turnos"("creado_en");
CREATE INDEX IF NOT EXISTS "liquidaciones_turnos_rendicion_id_idx" ON "liquidaciones_turnos"("rendicion_id");

ALTER TABLE "turnos" ADD COLUMN IF NOT EXISTS "liquidacion_id" TEXT;
CREATE INDEX IF NOT EXISTS "turnos_liquidacion_id_idx" ON "turnos"("liquidacion_id");
ALTER TABLE "pedidos" ADD COLUMN IF NOT EXISTS "liquidacion_turnos_id" TEXT;
CREATE INDEX IF NOT EXISTS "pedidos_liquidacion_turnos_id_idx" ON "pedidos"("liquidacion_turnos_id");

DO $$ BEGIN
  ALTER TABLE "liquidaciones_turnos" ADD CONSTRAINT "liquidaciones_turnos_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "liquidaciones_turnos" ADD CONSTRAINT "liquidaciones_turnos_rendicion_id_fkey" FOREIGN KEY ("rendicion_id") REFERENCES "rendiciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "turnos" ADD CONSTRAINT "turnos_liquidacion_id_fkey" FOREIGN KEY ("liquidacion_id") REFERENCES "liquidaciones_turnos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_liquidacion_turnos_id_fkey" FOREIGN KEY ("liquidacion_turnos_id") REFERENCES "liquidaciones_turnos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Las rendiciones ya no tienen días de corte: se rinde cuando se quiere, eligiendo las liquidaciones.
DELETE FROM "configuracion" WHERE "clave" = 'rendicion.dias_corte';
