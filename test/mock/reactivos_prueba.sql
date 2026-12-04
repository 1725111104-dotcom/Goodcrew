-- SOLO PRUEBAS: textos de relleno (no son los reactivos oficiales del BESSI-45).
INSERT INTO reactivos_bessi (id_reactivo, texto, id_blanda)
SELECT n, '[Reactivo ' || n || ' del BESSI-45 · redacción oficial sin modificar]', ((n - 1) % 5) + 1
FROM generate_series(1, 45) n
ON CONFLICT (id_reactivo) DO NOTHING;
