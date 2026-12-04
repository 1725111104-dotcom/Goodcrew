# GoodCrew

Plataforma para formar equipos equilibrados con inteligencia artificial y evaluar habilidades duras y blandas en cada actividad. Implementa los 92 requerimientos funcionales de la versión 92 del documento de requerimientos.

- **Servidor:** Node.js 20 o superior, **sin dependencias externas** (no hace falta `npm install`).
- **Base de datos y autenticación:** Supabase (PostgreSQL, Auth y Storage). Solo el servidor accede a las tablas, con la llave `service_role`.
- **Agente de IA:** OpenAI. Si no hay llave, falla o entrega una propuesta inválida, se usa el algoritmo de respaldo (RF-41).
- **Notificaciones:** dentro de la plataforma. El envío por correo queda preparado en `enviarCorreo()` de `src/services/notificaciones.js`. Los correos de verificación y de recuperación de contraseña los envía Supabase Auth.

## Puesta en marcha

### 1. Proyecto de Supabase

1. Crea un proyecto en [supabase.com](https://supabase.com).
2. En **SQL Editor** ejecuta, en este orden:
   - `sql/01_esquema.sql`: tablas, tipos, vistas, RLS y catálogo de habilidades blandas.
   - `sql/02_funciones.sql`: funciones atómicas que usa el servidor (crear actividad, versionar habilidades, confirmar equipos).
   - `sql/03_storage.sql`: bucket privado `fotos-perfil` para las fotos de perfil.
3. En **Authentication → URL Configuration**:
   - **Site URL:** la URL de tu app (por ejemplo `http://localhost:3000`).
   - **Redirect URLs:** agrega `http://localhost:3000/**` (y la URL de producción con `/**`).
4. En **Authentication → Providers → Email** deja activado **Confirm email** (RF-04).
5. Carga los 45 reactivos oficiales del BESSI-45 en español (RF-58). Prepara un CSV con el encabezado `id_reactivo,texto,id_blanda` (1 Autogestión, 2 Interacción social, 3 Cooperación, 4 Resiliencia emocional, 5 Innovación) y ejecuta:

   ```bash
   node scripts/cargar-reactivos.js reactivos.csv
   ```

   Mientras no estén cargados, la app funciona, pero no pide el cuestionario inicial.

### 2. Variables de entorno

```bash
cp .env.example .env
```

Completa `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y `SUPABASE_SECRET_KEY` (en Project Settings → API Keys; también se aceptan las claves antiguas `SUPABASE_ANON_KEY` y `SUPABASE_SERVICE_ROLE_KEY`) y `SESSION_SECRET`. Para generar el secreto:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Agrega `OPENAI_API_KEY` para que el agente de IA forme los equipos (el modelo se elige con `OPENAI_MODEL`, por defecto `gpt-4o-mini`).

### 3. Ejecutar

```bash
npm start          # o: node server.js
npm run dev        # reinicia al guardar cambios
npm test           # pruebas unitarias de la lógica de calificaciones y equipos
```

### 4. Primer administrador

El rol de administrador no está disponible en el registro (RF-01). Regístrate en la app y después ejecuta:

```bash
node scripts/crear-admin.js tu-correo@dominio.com
```

## Cómo está organizado

```
server.js                  Arranque del servidor y de las tareas periódicas
src/app.js                 Contexto de cada petición, sesión, permisos por rol (RF-82), CSRF y errores
src/http/                  Mini framework HTTP (rutas, cuerpos, multipart) y plantillas con escape automático
src/supabase/              Clientes REST de PostgREST, Auth y Storage (con fetch)
src/logic/                 Reglas puras y probadas: escala, calificaciones, equipos, validaciones, fechas
src/services/              Casos de uso por módulo (usuarios, habilidades, proyectos, equipos, evaluaciones, resultados, notificaciones, admin, tareas)
src/agente/openai.js       Agente de IA: recibe solo alias y valores (RF-42)
src/routes/                Pantallas y acciones de cada módulo
public/                    CSS, JavaScript del navegador e imágenes
sql/                       Scripts para Supabase
scripts/                   Utilidades (crear administrador, cargar reactivos)
test/unit/                 Pruebas de la lógica (node --test)
test/mock/, test/e2e/      Simulador local de Supabase y recorrido completo en navegador
```

## Reglas principales implementadas

| Tema | Regla |
|---|---|
| Escala (RF-44) | Muy bueno 100 · Bueno 75 · Regular 50 · Malo 25. Etiqueta de promedios: 88–100, 63–87, 38–62, 25–37 sobre el valor redondeado. |
| Calificación dura (RF-53 a RF-56) | 15% auto + 50% co + 35% docente. Si falta un componente, su peso se reparte en proporción (30/70 sin coevaluaciones; 58.82/41.18 sin autoevaluación) y queda **parcial**. Sin evaluación docente queda **pendiente**, salvo cierre excepcional. |
| Cuestionario (RF-60) | Puntuación = (promedio − 1) ÷ 4 × 100; valor = 25 + 0.75 × puntuación. |
| Blandas (RF-68 a RF-72) | 20% cuestionario + 80% promedio de los proyectos cerrados, por docente; sin coevaluaciones se conserva el cuestionario (estado **inicial**). La vista global promedia todos los docentes. |
| Equipos (RF-35, RF-36) | Cada estudiante en un solo equipo; tamaños con diferencia máxima de 1 y nunca menos de 2. Ejemplo: 11 estudiantes en equipos de 4 → 4, 4, 3. |
| Agente (RF-41, RF-42) | Dos intentos; si fallan, algoritmo de respaldo (reparto en serpiente con intercambios para equilibrar cada habilidad). Todo se valida antes de mostrarse. |
| Recordatorios (RF-85 a RF-87) | Una tarea revisa cada `SCHEDULER_MINUTES` minutos aperturas, recordatorios a 48 h y 24 h (sin repetirse) y periodos que terminaron con pendientes. |

## Pruebas

Pruebas unitarias (no requieren nada externo):

```bash
npm test
```

Recorrido completo en navegador contra un simulador local de Supabase y OpenAI (requiere PostgreSQL 16 y Playwright):

```bash
export PGHOST=/tmp PGPORT=54329 PGUSER=postgres PGDATABASE=goodcrew_test
./test/mock/preparar-bd.sh
node test/mock/mock-supabase.js &
SUPABASE_URL=http://localhost:54321 SUPABASE_SERVICE_ROLE_KEY=x SUPABASE_ANON_KEY=x \
SESSION_SECRET=una-cadena-de-al-menos-treinta-y-dos-caracteres \
OPENAI_API_KEY=x OPENAI_BASE_URL=http://localhost:54321/openai/v1 SCHEDULER_DISABLED=1 node server.js &
node test/e2e/recorrido.js
```

El recorrido verifica 26 escenarios: registro y verificación, cuestionario, código e invitaciones, equipos con IA y respaldo, estudiantes tardíos, coevaluaciones anónimas, evaluación docente, recordatorios, cierre normal y excepcional, historial, perfil, tema y colores, recuperación de contraseña, bloqueos del docente, administración y permisos.

> Los textos de `test/mock/reactivos_prueba.sql` son de relleno solo para pruebas; no son los reactivos oficiales del BESSI-45.

## Pendientes conocidos

- **Correo de notificaciones e invitaciones:** por ahora las notificaciones se ven dentro de la plataforma y el docente recibe los enlaces de invitación para compartirlos. Para activar el correo, implementa `enviarCorreo()`.
- **Reactivos del BESSI-45:** deben cargarse desde el archivo autorizado del instrumento.
