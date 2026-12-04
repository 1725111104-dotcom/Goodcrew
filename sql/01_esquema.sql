-- =====================================================================
-- GOODCREW - Script de creación de la base de datos (Supabase / PostgreSQL)
-- Ejecutar en el SQL Editor de Supabase.
-- =====================================================================

-- ---------- Tipos enumerados ----------
CREATE TYPE rol_usuario        AS ENUM ('estudiante', 'docente', 'administrador');
CREATE TYPE estado_usuario     AS ENUM ('pendiente', 'activo', 'inactivo');
CREATE TYPE estado_proyecto    AS ENUM ('activo', 'finalizado', 'cerrado');
CREATE TYPE tipo_periodo       AS ENUM ('autoevaluacion_dura', 'coevaluacion_dura',
                                        'docente_dura', 'coevaluacion_blanda');
CREATE TYPE tipo_eval_dura     AS ENUM ('autoevaluacion', 'coevaluacion', 'docente');
CREATE TYPE nivel_escala       AS ENUM ('muy_bueno', 'bueno', 'regular', 'malo');
CREATE TYPE estado_resultado   AS ENUM ('inicial', 'pendiente', 'parcial', 'definitivo');
CREATE TYPE origen_propuesta   AS ENUM ('agente', 'respaldo', 'manual');
CREATE TYPE estado_invitacion  AS ENUM ('enviada', 'aceptada', 'expirada');
CREATE TYPE tema_interfaz     AS ENUM ('claro', 'oscuro');

-- ---------- Módulos 1, 2 y 9: usuarios y sesiones ----------
CREATE TABLE usuarios (
    id_usuario      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    auth_id         UUID NOT NULL UNIQUE REFERENCES auth.users (id) ON DELETE RESTRICT,
    nombre          VARCHAR(80)  NOT NULL,
    apellidos       VARCHAR(120) NOT NULL,
    email           VARCHAR(254) NOT NULL UNIQUE
                    CHECK (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    telefono        VARCHAR(15)  CHECK (telefono IS NULL OR telefono ~ '^[0-9]{10}$'),
    rol             rol_usuario  NOT NULL,
    disciplina      VARCHAR(120),
    foto            VARCHAR(255) NOT NULL DEFAULT 'perfil_predeterminado.png',
    estado          estado_usuario NOT NULL DEFAULT 'pendiente',
    frase           VARCHAR(150),                                   -- RF-90, texto plano
    tema            tema_interfaz NOT NULL DEFAULT 'claro',          -- RF-91
    color_principal CHAR(7) NOT NULL DEFAULT '#5046E5'
                    CHECK (color_principal ~ '^#[0-9A-Fa-f]{6}$'),     -- RF-92
    color_secundario CHAR(7) NOT NULL DEFAULT '#F97316'
                    CHECK (color_secundario ~ '^#[0-9A-Fa-f]{6}$'),    -- RF-92
    fecha_registro  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT disciplina_estudiante CHECK (rol <> 'estudiante' OR disciplina IS NOT NULL)
);

CREATE TABLE sesiones_abiertas (
    id_sesion        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    token            TEXT NOT NULL UNIQUE,
    id_usuario       BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE CASCADE,
    fecha_creacion   TIMESTAMPTZ NOT NULL DEFAULT now(),
    fecha_expiracion TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_sesiones_usuario ON sesiones_abiertas (id_usuario);

CREATE TABLE bitacora_admin (
    id_bitacora     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_admin        BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_afectado     BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    accion          VARCHAR(40) NOT NULL,
    detalle         JSONB,
    fecha           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE bloqueos_docente (
    id_docente      BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_estudiante   BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    fecha           TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (id_docente, id_estudiante)
);

-- ---------- Módulo 3: habilidades ----------
CREATE TABLE habilidades_blandas (
    id_blanda       SMALLINT PRIMARY KEY,
    nombre          VARCHAR(40) NOT NULL UNIQUE
);

CREATE TABLE habilidades_duras (
    id_habilidad    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_docente      BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    nombre          VARCHAR(80) NOT NULL,
    nombre_normalizado VARCHAR(80) GENERATED ALWAYS AS (lower(btrim(nombre))) STORED,
    habilitada      BOOLEAN NOT NULL DEFAULT true,
    id_origen       BIGINT REFERENCES habilidades_duras (id_habilidad) ON DELETE SET NULL,
    fecha_creacion  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT nombre_unico_por_docente UNIQUE (id_docente, nombre_normalizado)
);

CREATE TABLE versiones_habilidad (
    id_version      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_habilidad    BIGINT NOT NULL REFERENCES habilidades_duras (id_habilidad) ON DELETE RESTRICT,
    numero          SMALLINT NOT NULL CHECK (numero >= 1),
    descripcion     TEXT NOT NULL,
    criterios       TEXT NOT NULL,
    vigente         BOOLEAN NOT NULL DEFAULT true,
    fecha           TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id_habilidad, numero)
);
CREATE UNIQUE INDEX una_version_vigente ON versiones_habilidad (id_habilidad) WHERE vigente;

-- ---------- Módulo 7: cuestionario inicial (BESSI-45) ----------
CREATE TABLE reactivos_bessi (
    id_reactivo     SMALLINT PRIMARY KEY CHECK (id_reactivo BETWEEN 1 AND 45),
    texto           TEXT NOT NULL,
    id_blanda       SMALLINT NOT NULL REFERENCES habilidades_blandas (id_blanda)
);

CREATE TABLE respuestas_cuestionario (
    id_estudiante   BIGINT   NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_reactivo     SMALLINT NOT NULL REFERENCES reactivos_bessi (id_reactivo),
    valor           SMALLINT NOT NULL CHECK (valor BETWEEN 1 AND 5),
    fecha           TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (id_estudiante, id_reactivo)
);

CREATE TABLE resultados_iniciales (
    id_estudiante   BIGINT   NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_blanda       SMALLINT NOT NULL REFERENCES habilidades_blandas (id_blanda),
    promedio        NUMERIC(3,2) NOT NULL CHECK (promedio BETWEEN 1 AND 5),
    puntuacion      NUMERIC(5,2) NOT NULL CHECK (puntuacion BETWEEN 0 AND 100),
    valor           NUMERIC(5,2) NOT NULL CHECK (valor BETWEEN 25 AND 100),
    fecha           TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (id_estudiante, id_blanda)
);

-- ---------- Módulo 4: proyectos ----------
CREATE TABLE proyectos (
    id_proyecto        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_docente         BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    nombre             VARCHAR(120) NOT NULL,
    descripcion        TEXT,
    codigo_acceso      CHAR(8) NOT NULL UNIQUE,
    tamano_equipo      SMALLINT NOT NULL DEFAULT 4 CHECK (tamano_equipo >= 2),
    estado             estado_proyecto NOT NULL DEFAULT 'activo',
    equipos_confirmados BOOLEAN NOT NULL DEFAULT false,
    cierre_excepcional BOOLEAN NOT NULL DEFAULT false,
    fecha_cierre_excepcional TIMESTAMPTZ,
    fecha_creacion     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE proyecto_habilidades_duras (
    id_proyecto     BIGINT NOT NULL REFERENCES proyectos (id_proyecto) ON DELETE RESTRICT,
    id_habilidad    BIGINT NOT NULL REFERENCES habilidades_duras (id_habilidad) ON DELETE RESTRICT,
    id_version      BIGINT NOT NULL REFERENCES versiones_habilidad (id_version) ON DELETE RESTRICT,
    PRIMARY KEY (id_proyecto, id_habilidad)
);

CREATE TABLE proyecto_habilidades_blandas (
    id_proyecto     BIGINT   NOT NULL REFERENCES proyectos (id_proyecto) ON DELETE RESTRICT,
    id_blanda       SMALLINT NOT NULL REFERENCES habilidades_blandas (id_blanda),
    PRIMARY KEY (id_proyecto, id_blanda)
);

CREATE TABLE periodos_evaluacion (
    id_periodo      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_proyecto     BIGINT NOT NULL REFERENCES proyectos (id_proyecto) ON DELETE RESTRICT,
    tipo            tipo_periodo NOT NULL,
    fecha_inicio    TIMESTAMPTZ NOT NULL,
    fecha_fin       TIMESTAMPTZ NOT NULL,
    reabierto       BOOLEAN NOT NULL DEFAULT false,
    UNIQUE (id_proyecto, tipo),
    CHECK (fecha_fin > fecha_inicio)
);

CREATE TABLE invitaciones (
    id_invitacion   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_proyecto     BIGINT NOT NULL REFERENCES proyectos (id_proyecto) ON DELETE RESTRICT,
    email           VARCHAR(254) NOT NULL,
    token_hash      CHAR(64) NOT NULL UNIQUE,          -- SHA-256 del token enviado por correo
    estado          estado_invitacion NOT NULL DEFAULT 'enviada',
    fecha_envio     TIMESTAMPTZ NOT NULL DEFAULT now(),
    fecha_expiracion TIMESTAMPTZ NOT NULL
);

CREATE TABLE participantes (
    id_proyecto     BIGINT NOT NULL REFERENCES proyectos (id_proyecto) ON DELETE RESTRICT,
    id_estudiante   BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    fecha_union     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (id_proyecto, id_estudiante)
);

-- ---------- Módulo 5: equipos ----------
CREATE TABLE generaciones_equipos (
    id_generacion   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_proyecto     BIGINT NOT NULL REFERENCES proyectos (id_proyecto) ON DELETE RESTRICT,
    origen          origen_propuesta NOT NULL,
    intentos        SMALLINT NOT NULL DEFAULT 1,
    valida          BOOLEAN NOT NULL,
    propuesta       JSONB NOT NULL,           -- solo identificadores internos, sin datos personales
    fecha           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE equipos (
    id_equipo       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_proyecto     BIGINT NOT NULL REFERENCES proyectos (id_proyecto) ON DELETE RESTRICT,
    numero          SMALLINT NOT NULL,
    origen          origen_propuesta NOT NULL,
    fecha_confirmacion TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id_proyecto, numero),
    UNIQUE (id_equipo, id_proyecto)
);

CREATE TABLE integrantes_equipo (
    id_proyecto     BIGINT NOT NULL,
    id_estudiante   BIGINT NOT NULL,
    id_equipo       BIGINT NOT NULL,
    fecha_asignacion TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (id_proyecto, id_estudiante),                       -- RF-35: un solo equipo por proyecto
    FOREIGN KEY (id_proyecto, id_estudiante) REFERENCES participantes (id_proyecto, id_estudiante),
    FOREIGN KEY (id_equipo, id_proyecto)     REFERENCES equipos (id_equipo, id_proyecto)
);

-- ---------- Módulo 6: evaluación de habilidades duras ----------
CREATE TABLE calificaciones_duras (
    id_calificacion BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_proyecto     BIGINT NOT NULL REFERENCES proyectos (id_proyecto) ON DELETE RESTRICT,
    id_habilidad    BIGINT NOT NULL,
    id_version      BIGINT NOT NULL REFERENCES versiones_habilidad (id_version) ON DELETE RESTRICT,
    id_evaluador    BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_evaluado     BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    tipo            tipo_eval_dura NOT NULL,
    nivel           nivel_escala NOT NULL,
    valor           SMALLINT NOT NULL CHECK (valor IN (25, 50, 75, 100)),
    fecha           TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (id_proyecto, id_habilidad) REFERENCES proyecto_habilidades_duras (id_proyecto, id_habilidad),
    UNIQUE (id_evaluador, id_evaluado, id_habilidad, id_proyecto, tipo),           -- RF-51
    CHECK ((tipo = 'autoevaluacion') = (id_evaluador = id_evaluado)),               -- RF-48
    CHECK ((nivel = 'muy_bueno' AND valor = 100) OR (nivel = 'bueno' AND valor = 75)
        OR (nivel = 'regular' AND valor = 50) OR (nivel = 'malo' AND valor = 25))  -- RF-44
);
CREATE INDEX idx_cal_duras_evaluado ON calificaciones_duras (id_proyecto, id_evaluado);

-- ---------- Módulo 7: coevaluación de habilidades blandas ----------
CREATE TABLE calificaciones_blandas (
    id_calificacion BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_proyecto     BIGINT   NOT NULL,
    id_blanda       SMALLINT NOT NULL,
    id_evaluador    BIGINT   NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_evaluado     BIGINT   NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    nivel           nivel_escala NOT NULL,
    valor           SMALLINT NOT NULL CHECK (valor IN (25, 50, 75, 100)),
    fecha           TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (id_proyecto, id_blanda) REFERENCES proyecto_habilidades_blandas (id_proyecto, id_blanda),
    UNIQUE (id_evaluador, id_evaluado, id_blanda, id_proyecto),                     -- RF-66
    CHECK (id_evaluador <> id_evaluado),                                            -- RF-64
    CHECK ((nivel = 'muy_bueno' AND valor = 100) OR (nivel = 'bueno' AND valor = 75)
        OR (nivel = 'regular' AND valor = 50) OR (nivel = 'malo' AND valor = 25))
);
CREATE INDEX idx_cal_blandas_evaluado ON calificaciones_blandas (id_proyecto, id_evaluado);

-- ---------- Módulo 8: resultados por proyecto y acumulados ----------
CREATE TABLE resultados_proyecto_duras (
    id_proyecto       BIGINT NOT NULL REFERENCES proyectos (id_proyecto) ON DELETE RESTRICT,
    id_estudiante     BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_habilidad      BIGINT NOT NULL REFERENCES habilidades_duras (id_habilidad) ON DELETE RESTRICT,
    autoevaluacion    NUMERIC(5,2),
    prom_coevaluacion NUMERIC(5,2),
    eval_docente      NUMERIC(5,2),
    calificacion      NUMERIC(5,2) CHECK (calificacion IS NULL OR calificacion BETWEEN 25 AND 100),
    estado            estado_resultado NOT NULL,
    fecha_calculo     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (id_proyecto, id_estudiante, id_habilidad)
);

CREATE TABLE resultados_proyecto_blandas (
    id_proyecto     BIGINT   NOT NULL REFERENCES proyectos (id_proyecto) ON DELETE RESTRICT,
    id_estudiante   BIGINT   NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_blanda       SMALLINT NOT NULL REFERENCES habilidades_blandas (id_blanda),
    promedio        NUMERIC(5,2) NOT NULL CHECK (promedio BETWEEN 25 AND 100),
    fecha_calculo   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (id_proyecto, id_estudiante, id_blanda)
);

CREATE TABLE acumulados_duras (
    id_estudiante   BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_habilidad    BIGINT NOT NULL REFERENCES habilidades_duras (id_habilidad) ON DELETE RESTRICT,
    valor           NUMERIC(5,2) NOT NULL CHECK (valor BETWEEN 25 AND 100),
    estado          estado_resultado NOT NULL,
    fecha_actualizacion TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (id_estudiante, id_habilidad)
);

CREATE TABLE acumulados_blandas (
    id_estudiante   BIGINT   NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_docente      BIGINT   NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_blanda       SMALLINT NOT NULL REFERENCES habilidades_blandas (id_blanda),
    valor           NUMERIC(5,2) NOT NULL CHECK (valor BETWEEN 25 AND 100),
    estado          estado_resultado NOT NULL,
    fecha_actualizacion TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (id_estudiante, id_docente, id_blanda)
);

-- ---------- Módulo 10: notificaciones ----------
CREATE TABLE notificaciones (
    id_notificacion BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    id_usuario      BIGINT NOT NULL REFERENCES usuarios (id_usuario) ON DELETE RESTRICT,
    id_proyecto     BIGINT REFERENCES proyectos (id_proyecto) ON DELETE RESTRICT,
    tipo            VARCHAR(40) NOT NULL,      -- asignacion, apertura, recordatorio_48h, recordatorio_24h, pendientes, resultados
    titulo          VARCHAR(150) NOT NULL,
    mensaje         TEXT NOT NULL,
    clave_unica     VARCHAR(120) UNIQUE,       -- evita recordatorios repetidos (RF-86)
    leida           BOOLEAN NOT NULL DEFAULT false,
    enviada_correo  BOOLEAN NOT NULL DEFAULT false,
    fecha           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notif_usuario ON notificaciones (id_usuario, leida);

-- ---------- Vistas ----------
-- Calificaciones recibidas sin la identidad del evaluador (RF-50, RF-65)
CREATE VIEW vista_calificaciones_recibidas AS
SELECT id_proyecto, id_evaluado, 'dura' AS categoria, id_habilidad AS id_hab,
       tipo::text AS tipo, valor, fecha
FROM calificaciones_duras
UNION ALL
SELECT id_proyecto, id_evaluado, 'blanda', id_blanda, 'coevaluacion', valor, fecha
FROM calificaciones_blandas;

-- Seguimiento de coevaluaciones duras esperadas vs. registradas (RF-57, RF-89)
CREATE VIEW vista_seguimiento AS
SELECT a.id_proyecto, a.id_equipo, a.id_estudiante AS id_evaluador,
       b.id_estudiante AS id_evaluado, phd.id_habilidad,
       (cd.id_calificacion IS NOT NULL) AS completada
FROM integrantes_equipo a
JOIN integrantes_equipo b
     ON b.id_equipo = a.id_equipo AND b.id_estudiante <> a.id_estudiante
JOIN proyecto_habilidades_duras phd ON phd.id_proyecto = a.id_proyecto
LEFT JOIN calificaciones_duras cd
     ON cd.id_proyecto = a.id_proyecto AND cd.id_evaluador = a.id_estudiante
    AND cd.id_evaluado = b.id_estudiante AND cd.id_habilidad = phd.id_habilidad
    AND cd.tipo = 'coevaluacion';

-- ---------- Seguridad: RLS activado en todas las tablas ----------
-- El servidor usa la llave service_role; ningún cliente accede directo a las tablas.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'usuarios','sesiones_abiertas','bitacora_admin','bloqueos_docente','habilidades_blandas',
    'habilidades_duras','versiones_habilidad','reactivos_bessi','respuestas_cuestionario',
    'resultados_iniciales','proyectos','proyecto_habilidades_duras','proyecto_habilidades_blandas',
    'periodos_evaluacion','invitaciones','participantes','generaciones_equipos','equipos',
    'integrantes_equipo','calificaciones_duras','calificaciones_blandas',
    'resultados_proyecto_duras','resultados_proyecto_blandas','acumulados_duras',
    'acumulados_blandas','notificaciones']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;

-- Catálogo fijo de solo lectura (RF-19)
CREATE POLICY lectura_blandas  ON habilidades_blandas FOR SELECT USING (true);
CREATE POLICY lectura_reactivos ON reactivos_bessi    FOR SELECT USING (true);

-- ---------- Datos iniciales ----------
INSERT INTO habilidades_blandas (id_blanda, nombre) VALUES
  (1, 'Autogestión'), (2, 'Interacción social'), (3, 'Cooperación'),
  (4, 'Resiliencia emocional'), (5, 'Innovación');

-- Los 45 reactivos del BESSI-45 en español se cargan desde el archivo
-- autorizado del instrumento, sin modificar su redacción (RF-58), con:
-- INSERT INTO reactivos_bessi (id_reactivo, texto, id_blanda) VALUES (1, '<reactivo 1>', <dominio>), ...;
