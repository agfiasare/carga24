-- Teléfono confirmado por el staff: hasta entonces no se vinculan al jugador los pedidos
-- registrados con su número.
ALTER TABLE "usuarios" ADD COLUMN     "telefono_confirmado" BOOLEAN NOT NULL DEFAULT false;

-- Los jugadores que ya existen quedan como estaban: sus pedidos ya están vinculados.
UPDATE "usuarios" SET "telefono_confirmado" = true WHERE "tipo" = 'jugador' AND "telefono" IS NOT NULL;
