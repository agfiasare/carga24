-- CreateTable
CREATE TABLE "arqueos" (
    "id" TEXT NOT NULL,
    "desde" TIMESTAMP(3) NOT NULL,
    "hasta" TIMESTAMP(3) NOT NULL,
    "saldo_inicial" INTEGER NOT NULL,
    "cierres" INTEGER NOT NULL,
    "sin_turno" INTEGER NOT NULL,
    "ajustes" INTEGER NOT NULL,
    "liquidaciones" INTEGER NOT NULL,
    "esperado" INTEGER NOT NULL,
    "contado" INTEGER NOT NULL,
    "cuentas" JSONB NOT NULL,
    "diferencia" INTEGER NOT NULL,
    "nota" TEXT,
    "creado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "arqueos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "arqueos_creado_en_idx" ON "arqueos"("creado_en");

-- AddForeignKey
ALTER TABLE "arqueos" ADD CONSTRAINT "arqueos_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Permiso nuevo para el perfil Admin.
INSERT INTO "perfil_permisos" ("perfil_id", "permiso")
SELECT p."id", 'caja.arqueo'
FROM "perfiles" p
WHERE p."nombre" = 'Admin'
ON CONFLICT DO NOTHING;
