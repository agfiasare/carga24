-- Corrección del cliente (09/12): la comisión de la plataforma es sobre el neto cargado, no sobre neto − extracciones.
-- Las extracciones ya no le restan. Idempotente.
UPDATE "pedidos" SET "comision_plataforma" = 0 WHERE "tipo" = 'retiro' AND "comision_plataforma" <> 0;
