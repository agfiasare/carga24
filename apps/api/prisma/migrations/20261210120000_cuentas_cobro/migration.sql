-- Varias cuentas de cobro (alias o CBU), cada una activa o no.
CREATE TABLE "cuentas_cobro" (
    "id" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    "titular" TEXT,
    "banco" TEXT,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cuentas_cobro_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cuentas_cobro_alias_key" ON "cuentas_cobro"("alias");

-- El alias que estaba en Configuración pasa a ser la primera cuenta de cobro (activa).
INSERT INTO "cuentas_cobro" ("id", "alias", "titular", "banco", "activa", "actualizado_en")
SELECT gen_random_uuid()::text,
       a."valor" #>> '{}',
       NULLIF((SELECT t."valor" #>> '{}' FROM "configuracion" t WHERE t."clave" = 'pago.titular'), ''),
       NULLIF((SELECT b."valor" #>> '{}' FROM "configuracion" b WHERE b."clave" = 'pago.banco'), ''),
       true,
       CURRENT_TIMESTAMP
FROM "configuracion" a
WHERE a."clave" = 'pago.alias' AND COALESCE(a."valor" #>> '{}', '') <> '';

DELETE FROM "configuracion" WHERE "clave" IN ('pago.alias', 'pago.titular', 'pago.banco');

-- Permiso nuevo para los perfiles Admin y Supervisor.
INSERT INTO "perfil_permisos" ("perfil_id", "permiso")
SELECT p."id", 'cuentas_cobro.gestionar'
FROM "perfiles" p
WHERE p."nombre" IN ('Admin', 'Supervisor')
ON CONFLICT DO NOTHING;
