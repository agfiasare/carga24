-- Cierre por inactividad: última vez que la persona usó la pantalla.
ALTER TABLE "sesiones" ADD COLUMN     "ultima_actividad_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Minutos sin uso antes de cerrar la sesión (0 = sin límite). Staff: 30 minutos; jugadores: sin límite.
INSERT INTO "configuracion" ("clave", "valor", "actualizado_en") VALUES
  ('seguridad.inactividad_staff', '30', NOW()),
  ('seguridad.inactividad_jugador', '0', NOW())
ON CONFLICT DO NOTHING;
