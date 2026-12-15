-- Foto de perfil o ícono de cada usuario.
ALTER TABLE "usuarios" ADD COLUMN IF NOT EXISTS "avatar_clave" TEXT;
ALTER TABLE "usuarios" ADD COLUMN IF NOT EXISTS "avatar_foto_en" TIMESTAMP(3);
ALTER TABLE "usuarios" ADD COLUMN IF NOT EXISTS "avatar_icono" TEXT;
