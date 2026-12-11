-- Respuestas de la agencia (07/12): la rendición a Palpitos y los impuestos del banco salen
-- de la caja; el Mercado Pago es un fondo fijo aparte para pagar extracciones.
ALTER TYPE "TipoMovimientoCaja" ADD VALUE 'rendicion';
ALTER TYPE "TipoMovimientoCaja" ADD VALUE 'impuestos';

ALTER TABLE "arqueos" ADD COLUMN     "fondo" INTEGER,
ADD COLUMN     "fondo_contado" INTEGER,
ADD COLUMN     "impuestos" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "rendiciones" INTEGER NOT NULL DEFAULT 0;

-- Fondo de Mercado Pago para extracciones: hoy $ 6.000.000 (se cambia en Configuración).
INSERT INTO "configuracion" ("clave", "valor", "actualizado_en")
VALUES ('caja.fondo_extracciones', '600000000', CURRENT_TIMESTAMP)
ON CONFLICT ("clave") DO NOTHING;
