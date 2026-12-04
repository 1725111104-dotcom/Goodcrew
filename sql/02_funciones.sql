-- =====================================================================
-- GOODCREW - Funciones del servidor (ejecutar después de 01_esquema.sql)
-- Operaciones que deben ser atómicas. Solo las llama el servidor con la llave service_role.
-- =====================================================================

-- RF-23, RF-25, RF-26, RF-27, RF-28: crea el proyecto con sus habilidades y periodos en una sola transacción.
CREATE OR REPLACE FUNCTION gc_crear_proyecto(p_docente BIGINT, p_datos JSONB)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_id BIGINT;
  v_hab BIGINT;
  v_ver BIGINT;
  v_per JSONB;
BEGIN
  INSERT INTO proyectos (id_docente, nombre, descripcion, codigo_acceso, tamano_equipo)
  VALUES (p_docente, p_datos->>'nombre', p_datos->>'descripcion', p_datos->>'codigo', (p_datos->>'tamano')::SMALLINT)
  RETURNING id_proyecto INTO v_id;

  FOR v_hab IN SELECT (jsonb_array_elements_text(p_datos->'duras'))::BIGINT LOOP
    SELECT v.id_version INTO v_ver
    FROM habilidades_duras h JOIN versiones_habilidad v ON v.id_habilidad = h.id_habilidad AND v.vigente
    WHERE h.id_habilidad = v_hab AND h.id_docente = p_docente AND h.habilitada;
    IF v_ver IS NULL THEN
      RAISE EXCEPTION 'La habilidad dura % no está habilitada en tu catálogo.', v_hab;
    END IF;
    INSERT INTO proyecto_habilidades_duras (id_proyecto, id_habilidad, id_version) VALUES (v_id, v_hab, v_ver);
  END LOOP;

  INSERT INTO proyecto_habilidades_blandas (id_proyecto, id_blanda)
  SELECT v_id, (x)::SMALLINT FROM jsonb_array_elements_text(p_datos->'blandas') x;

  FOR v_per IN SELECT * FROM jsonb_array_elements(p_datos->'periodos') LOOP
    INSERT INTO periodos_evaluacion (id_proyecto, tipo, fecha_inicio, fecha_fin)
    VALUES (v_id, (v_per->>'tipo')::tipo_periodo, (v_per->>'inicio')::TIMESTAMPTZ, (v_per->>'fin')::TIMESTAMPTZ);
  END LOOP;

  RETURN jsonb_build_object('id_proyecto', v_id);
END $$;

-- RF-15, RF-17, RF-22: crea una habilidad dura con su primera versión (o copia de otra, RF-15).
CREATE OR REPLACE FUNCTION gc_crear_habilidad(p_docente BIGINT, p_nombre TEXT, p_descripcion TEXT, p_criterios TEXT, p_origen BIGINT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE v_id BIGINT;
BEGIN
  INSERT INTO habilidades_duras (id_docente, nombre, id_origen)
  VALUES (p_docente, btrim(p_nombre), p_origen)
  RETURNING id_habilidad INTO v_id;
  INSERT INTO versiones_habilidad (id_habilidad, numero, descripcion, criterios, vigente)
  VALUES (v_id, 1, p_descripcion, p_criterios, true);
  RETURN jsonb_build_object('id_habilidad', v_id);
END $$;

-- RF-17, RF-21: modifica una habilidad dura. Si la versión vigente ya tiene calificaciones,
-- la modificación se guarda como versión nueva y las calificaciones conservan la anterior.
CREATE OR REPLACE FUNCTION gc_editar_habilidad(p_docente BIGINT, p_habilidad BIGINT, p_nombre TEXT, p_descripcion TEXT, p_criterios TEXT)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_ver versiones_habilidad%ROWTYPE;
  v_usada BOOLEAN;
  v_nueva BOOLEAN := false;
BEGIN
  PERFORM 1 FROM habilidades_duras WHERE id_habilidad = p_habilidad AND id_docente = p_docente FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La habilidad no pertenece a tu catálogo.'; END IF;

  UPDATE habilidades_duras SET nombre = btrim(p_nombre) WHERE id_habilidad = p_habilidad;

  SELECT * INTO v_ver FROM versiones_habilidad WHERE id_habilidad = p_habilidad AND vigente;
  IF v_ver.descripcion IS DISTINCT FROM p_descripcion OR v_ver.criterios IS DISTINCT FROM p_criterios THEN
    v_usada := EXISTS (SELECT 1 FROM calificaciones_duras WHERE id_version = v_ver.id_version);
    IF v_usada THEN
      UPDATE versiones_habilidad SET vigente = false WHERE id_version = v_ver.id_version;
      INSERT INTO versiones_habilidad (id_habilidad, numero, descripcion, criterios, vigente)
      VALUES (p_habilidad, v_ver.numero + 1, p_descripcion, p_criterios, true);
      v_nueva := true;
    ELSE
      UPDATE versiones_habilidad SET descripcion = p_descripcion, criterios = p_criterios, fecha = now()
      WHERE id_version = v_ver.id_version;
    END IF;
  END IF;
  RETURN jsonb_build_object('nueva_version', v_nueva);
END $$;

-- RF-39: guarda la distribución confirmada. p_equipos = [[id_estudiante, ...], ...]
CREATE OR REPLACE FUNCTION gc_confirmar_equipos(p_proyecto BIGINT, p_origen origen_propuesta, p_equipos JSONB)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_proy proyectos%ROWTYPE;
  v_eq JSONB;
  v_num SMALLINT := 0;
  v_id BIGINT;
BEGIN
  SELECT * INTO v_proy FROM proyectos WHERE id_proyecto = p_proyecto FOR UPDATE;
  IF v_proy.estado <> 'activo' THEN RAISE EXCEPTION 'Los equipos solo se confirman con la actividad Activa.'; END IF;
  IF v_proy.equipos_confirmados THEN RAISE EXCEPTION 'Los equipos de esta actividad ya fueron confirmados.'; END IF;

  FOR v_eq IN SELECT * FROM jsonb_array_elements(p_equipos) LOOP
    IF jsonb_array_length(v_eq) < 2 THEN RAISE EXCEPTION 'Ningún equipo puede tener menos de 2 integrantes.'; END IF;
    v_num := v_num + 1;
    INSERT INTO equipos (id_proyecto, numero, origen) VALUES (p_proyecto, v_num, p_origen) RETURNING id_equipo INTO v_id;
    INSERT INTO integrantes_equipo (id_proyecto, id_estudiante, id_equipo)
    SELECT p_proyecto, (x)::BIGINT, v_id FROM jsonb_array_elements_text(v_eq) x;
  END LOOP;

  UPDATE proyectos SET equipos_confirmados = true WHERE id_proyecto = p_proyecto;
  RETURN jsonb_build_object('equipos', v_num);
END $$;

-- RF-43: asigna estudiantes sin equipo a un equipo existente o a uno nuevo (mínimo 2).
CREATE OR REPLACE FUNCTION gc_asignar_tardios(p_proyecto BIGINT, p_estudiantes JSONB, p_equipo BIGINT DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  v_proy proyectos%ROWTYPE;
  v_id BIGINT := p_equipo;
BEGIN
  SELECT * INTO v_proy FROM proyectos WHERE id_proyecto = p_proyecto FOR UPDATE;
  IF v_proy.estado <> 'activo' THEN RAISE EXCEPTION 'Los equipos no se pueden modificar después de finalizar la actividad.'; END IF;
  IF v_id IS NULL THEN
    IF jsonb_array_length(p_estudiantes) < 2 THEN RAISE EXCEPTION 'Un equipo nuevo debe reunir al menos 2 estudiantes sin equipo.'; END IF;
    INSERT INTO equipos (id_proyecto, numero, origen)
    VALUES (p_proyecto, (SELECT coalesce(max(numero), 0) + 1 FROM equipos WHERE id_proyecto = p_proyecto), 'manual')
    RETURNING id_equipo INTO v_id;
  ELSIF NOT EXISTS (SELECT 1 FROM equipos WHERE id_equipo = v_id AND id_proyecto = p_proyecto) THEN
    RAISE EXCEPTION 'El equipo no pertenece a esta actividad.';
  END IF;
  INSERT INTO integrantes_equipo (id_proyecto, id_estudiante, id_equipo)
  SELECT p_proyecto, (x)::BIGINT, v_id FROM jsonb_array_elements_text(p_estudiantes) x;
  RETURN jsonb_build_object('id_equipo', v_id);
END $$;

-- Solo el servidor (service_role) puede ejecutar estas funciones.
DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'gc_crear_proyecto(bigint, jsonb)',
    'gc_crear_habilidad(bigint, text, text, text, bigint)',
    'gc_editar_habilidad(bigint, bigint, text, text, text)',
    'gc_confirmar_equipos(bigint, origen_propuesta, jsonb)',
    'gc_asignar_tardios(bigint, jsonb, bigint)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;
