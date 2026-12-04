-- =====================================================================
-- GOODCREW - Bucket privado para fotos de perfil (RF-09, RF-14)
-- Ejecutar en el SQL Editor de Supabase. El servidor sube y lee las fotos con la llave service_role.
-- =====================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('fotos-perfil', 'fotos-perfil', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;
