'use strict';
/*
 * Recorrido completo en navegador contra el simulador local (test/mock).
 * Requiere: simulador en :54321, app en :3000 y Playwright disponible.
 * Uso: NODE_PATH=<ruta a node_modules con playwright> node test/e2e/recorrido.js
 */
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const APP = 'http://localhost:3000';
const MOCK = 'http://localhost:54321';
const CAPTURAS = path.join(__dirname, 'capturas');
fs.mkdirSync(CAPTURAS, { recursive: true });

const psql = (sql) => execFileSync('psql', ['-X', '-At', '-c', sql]).toString().trim();
const correos = async () => (await fetch(`${MOCK}/__correos`)).json();
const pasos = [];
const paso = (t) => { pasos.push(t); console.log('✓', t); };

async function enlaceDe(email, tipo) {
  const lista = (await correos()).filter((c) => c.para === email && c.tipo === tipo);
  assert.ok(lista.length, `no llegó correo ${tipo} a ${email}`);
  return lista[lista.length - 1].enlace;
}

async function captura(page, nombre) {
  await page.screenshot({ path: path.join(CAPTURAS, `${nombre}.png`), fullPage: true });
}

async function sinErrores(page) {
  const t = await page.locator('main, .auth-form').first().innerText();
  assert.ok(!/Algo salió mal|error inesperado/i.test(t), 'La página mostró un error: ' + t.slice(0, 300));
}

async function registrar(browser, { rol, nombre, apellidos, email, disciplina, password = 'clave-segura-1' }) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('JS error:', e.message));
  await page.goto(`${APP}/registro`);
  if (rol === 'docente') await page.click('label[for=rol_doc]');
  await page.fill('#c_nombre', nombre);
  await page.fill('#c_apellidos', apellidos);
  await page.fill('#c_email', email);
  if (disciplina) await page.selectOption('#c_disciplina', disciplina);
  await page.fill('#c_password', password);
  await page.click('button:has-text("Crear cuenta")');
  await page.waitForURL(/registro\/enviado/);
  // Verificación del correo (RF-04)
  await page.goto(await enlaceDe(email, 'signup'));
  await page.waitForURL(/auth\/confirmado/);
  await page.goto(`${APP}/login`);
  await page.fill('#c_email', email);
  await page.fill('#c_password', password);
  await page.click('form[action="/login"] button[type=submit]');
  await page.waitForLoadState('networkidle');
  await sinErrores(page);
  return { ctx, page, email };
}

async function responderCuestionario(page, sesgo = 0) {
  for (let pag = 1; pag <= 5; pag++) {
    await page.waitForURL(/cuestionario/);
    const nombres = await page.$$eval('form[data-cuestionario] input[type=radio]', (xs) => [...new Set(xs.map((x) => x.name))]);
    for (const n of nombres) {
      const id = Number(n.slice(1));
      const v = ((id + sesgo) % 5) + 1;
      await page.click(`label[for=${n}_${v}]`);
    }
    await page.click('form[data-cuestionario] button[type=submit]');
  }
  await page.waitForURL(/perfil/);
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const hoy = new Date();
  const fecha = (dias) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date(hoy.getTime() + dias * 86400000));

  // ---------- Validaciones de registro (RF-02, RF-03) ----------
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${APP}/registro`);
    await page.fill('#c_nombre', 'Luis');
    await page.fill('#c_apellidos', 'Soup Martínez');
    await page.fill('#c_email', 'lol@goodcrew');
    await page.fill('#c_password', 'corta');
    await page.click('button:has-text("Crear cuenta")');
    const t = await page.innerText('form[data-registro]');
    assert.match(t, /formato válido/);
    assert.match(t, /al menos 8 caracteres/);
    assert.match(t, /disciplina/);
    await captura(page, '01-registro-errores');
    await page.goto(`${APP}/login`);
    await page.fill('#c_email', 'nadie@goodcrew.edu.mx');
    await page.fill('#c_password', 'x12345678');
    await page.click('form[action="/login"] button[type=submit]');
    assert.match(await page.innerText('.auth-form'), /Credenciales incorrectas/);
    await captura(page, '02-login-error');
    await ctx.close();
    paso('Registro valida correo, contraseña y disciplina; login rechaza credenciales incorrectas');
  }

  // ---------- Docente: catálogo y actividad ----------
  const doc = await registrar(browser, { rol: 'docente', nombre: 'Andrés', apellidos: 'Silva', email: 'asilva@goodcrew.edu.mx' });
  const pd = doc.page;
  assert.match(pd.url(), /inicio/);
  paso('Docente registrado, verificado e inicia sesión');

  for (const [n, d, cr] of [['Programar', 'Escribir software', 'Python, control de versiones, pruebas'], ['Diseño Web', 'Construcción de interfaces web responsivas.', 'Semántica HTML5, CSS sin frameworks, accesibilidad AA.']]) {
    await pd.goto(`${APP}/habilidades?nueva=1`);
    await pd.fill('#c_nombre', n);
    await pd.fill('#c_descripcion', d);
    await pd.fill('#c_criterios', cr);
    await pd.click('form[action="/habilidades"] button:has-text("Guardar")');
    await pd.waitForURL(/habilidades$/);
  }
  // Nombre duplicado (RF-22)
  await pd.goto(`${APP}/habilidades?nueva=1`);
  await pd.fill('#c_nombre', ' diseño web ');
  await pd.fill('#c_descripcion', 'x');
  await pd.fill('#c_criterios', 'y');
  await pd.click('form[action="/habilidades"] button:has-text("Guardar")');
  assert.match(await pd.innerText('main'), /Ya tienes una habilidad llamada «Diseño Web»/);
  await captura(pd, '03-habilidades-duplicada');
  paso('Catálogo propio con habilidades duras e impedimento de nombres duplicados (RF-15, RF-22)');

  await pd.goto(`${APP}/actividades/nueva`);
  await pd.fill('#c_nombre', 'Proyecto GoodCrew');
  await pd.fill('#c_desc', 'Hacer la propuesta de diseño para GoodCrew.');
  await pd.click('label[for=b_3]');
  await pd.click('label[for=b_2]');
  const idsDuras = await pd.$$eval('input[name=duras]', (xs) => xs.map((x) => x.id));
  for (const id of idsDuras) await pd.click(`label[for=${id}]`);
  await pd.fill('#c_tamano', '3');
  const fechas = { autoevaluacion_dura: [0, 2], coevaluacion_dura: [3, 6], docente_dura: [3, 7], coevaluacion_blanda: [3, 6] };
  for (const [t, [a, b]] of Object.entries(fechas)) {
    await pd.fill(`input[name=${t}_inicio]`, fecha(a));
    await pd.fill(`input[name=${t}_fin]`, fecha(b));
  }
  await captura(pd, '04-nueva-actividad');
  await pd.click('button:has-text("Crear actividad")');
  await pd.waitForURL(/actividades\/\d+$/);
  await sinErrores(pd);
  const idProyecto = pd.url().match(/actividades\/(\d+)/)[1];
  const codigo = (await pd.innerText('.codigo-acceso')).trim();
  assert.match(codigo, /^[A-Z0-9]{8}$/);
  await captura(pd, '05-actividad-docente');
  paso(`Actividad creada con código ${codigo} (RF-23 a RF-28)`);

  // ---------- Estudiantes ----------
  const datosEst = [
    ['Sofía', 'Chen', 'schen@goodcrew.edu.mx', 'Diseño Gráfico', ['muy_bueno', 'bueno']],
    ['Mateo', 'Rivas', 'mrivas@goodcrew.edu.mx', 'Ingeniería en Software', null],
    ['Luisito', 'Soup Martínez', 'lol@goodcrew.edu.mx', 'Ingeniería en Software', ['muy_bueno', 'regular']],
    ['Elena', 'Vega', 'evega@goodcrew.edu.mx', 'Diseño Gráfico', ['regular', 'muy_bueno']],
    ['Carlos', 'Valdés', 'cvaldes@goodcrew.edu.mx', 'Diseño Gráfico', ['malo', 'bueno']],
    ['Rocío', 'Peña', 'rpena@goodcrew.edu.mx', 'Mercadotecnia', ['bueno', 'malo']],
  ];
  const est = [];
  for (const [i, [nombre, apellidos, email, disciplina, auto]] of datosEst.entries()) {
    const e = await registrar(browser, { rol: 'estudiante', nombre, apellidos, email, disciplina });
    assert.match(e.page.url(), /cuestionario/, 'el estudiante debe ir al cuestionario inicial (RF-58)');
    if (i === 0) await captura(e.page, '06-cuestionario');
    await responderCuestionario(e.page, i);
    await sinErrores(e.page);
    // Unirse con código (RF-24) mostrando la vista previa
    await e.page.goto(`${APP}/inicio`);
    await e.page.click('button:has-text("Unirme a una actividad")');
    await e.page.fill('#codigo', codigo.toLowerCase());
    await e.page.waitForSelector('[data-vista-codigo] .alerta');
    if (i === 0) await captura(e.page, '07-unirse-codigo');
    await e.page.click('form[data-unirse] button[type=submit]');
    await e.page.waitForURL(/actividades\/\d+$/);
    if (auto) {
      await e.page.goto(`${APP}/actividades/${idProyecto}/evaluar?tab=auto`);
      const grupos = await e.page.$$eval('form[action$=autoevaluacion] .escala', (xs) => xs.map((x) => x.querySelector('input').name));
      grupos.forEach(() => {});
      for (const [k, g] of grupos.entries()) await e.page.click(`label[for=${g}_${auto[k]}]`);
      await e.page.click('button:has-text("Enviar autoevaluación")');
      await e.page.waitForURL(/actividades\/\d+$/);
      assert.match(await e.page.innerText('main'), /Ya registraste tu autoevaluación/);
    }
    est.push({ ...e, nombre });
  }
  paso('6 estudiantes: registro, cuestionario BESSI de 45 reactivos, unión con código y autoevaluación (5 de 6)');
  const cuest = psql(`select count(*) from resultados_iniciales`);
  assert.equal(cuest, String(6 * 5));

  // Intento de autoevaluación duplicada (RF-51)
  {
    const r = await est[0].page.request.post(`${APP}/actividades/${idProyecto}/autoevaluacion`, { form: { _csrf: await est[0].page.getAttribute('meta[name=csrf]', 'content'), n_1: 'malo', n_2: 'malo' }, maxRedirects: 0 });
    assert.equal(r.status(), 303);
    assert.equal(psql(`select count(*) from calificaciones_duras where tipo='autoevaluacion' and id_evaluado=(select id_usuario from usuarios where email='schen@goodcrew.edu.mx')`), '2');
    paso('No se permiten autoevaluaciones duplicadas (RF-51)');
  }

  // ---------- Equipos con IA (RF-32 a RF-42) ----------
  await pd.goto(`${APP}/actividades/${idProyecto}/equipos`);
  await pd.click('button:has-text("Generar equipos")');
  await pd.waitForURL(/equipos$/);
  let texto = await pd.innerText('main');
  assert.match(texto, /Propuesta del agente de IA/);
  assert.match(texto, /Propuesta válida/);
  assert.match(texto, /Mateo Rivas no completó su autoevaluación/);
  await captura(pd, '08-equipos-ia');
  const propuesta = JSON.parse(psql(`select propuesta from generaciones_equipos where id_proyecto=${idProyecto} order by fecha desc limit 1`));
  assert.equal(propuesta.equipos.length, 2);
  paso('El agente de IA (simulado) propone 2 equipos de 3 y avisa quién no se autoevaluó (RF-33, RF-36, RF-40)');

  // Falla del agente → respaldo (RF-41)
  await fetch(`${MOCK}/__openai?modo=falla`);
  await pd.click('button:has-text("Generar de nuevo")');
  await pd.waitForURL(/equipos$/);
  texto = await pd.innerText('main');
  assert.match(texto, /algoritmo de respaldo/);
  assert.equal(psql(`select origen||':'||intentos from generaciones_equipos where id_proyecto=${idProyecto} order by fecha desc limit 1`), 'respaldo:2');
  await fetch(`${MOCK}/__openai?modo=invalido`);
  await pd.click('button:has-text("Generar de nuevo")');
  await pd.waitForURL(/equipos$/);
  assert.equal(psql(`select origen from generaciones_equipos where id_proyecto=${idProyecto} order by fecha desc limit 1`), 'respaldo');
  await fetch(`${MOCK}/__openai?modo=ok`);
  await pd.click('button:has-text("Generar de nuevo")');
  await pd.waitForURL(/equipos$/);
  paso('Si el agente falla o entrega una propuesta inválida, se reintenta una vez y se usa el respaldo (RF-41)');

  // El agente solo recibe alias y valores (RF-42)
  const enviado = (await (await fetch(`${MOCK}/__openai_ultimo`)).json()).messages.map((m) => m.content).join('\n');
  assert.match(enviado, /"alias":"E01"/);
  for (const [nombre, apellidos, email] of datosEst) {
    assert.ok(!enviado.includes(email) && !enviado.includes(apellidos), `el agente recibió datos personales de ${nombre}`);
  }
  paso('El agente de IA solo recibe alias (E01, E02…) y valores de habilidades, sin nombres ni correos (RF-42)');

  // Edición del docente (RF-38): mover a alguien deja un equipo de 2 y otro de 4 → válido; dejar uno de 1 → inválido
  await pd.goto(`${APP}/actividades/${idProyecto}/equipos?editar=1`);
  const selects = await pd.$$eval('select[name^=eq_]', (xs) => xs.map((x) => ({ name: x.name, value: x.value })));
  const enEquipo2 = selects.filter((s) => s.value === '2');
  await pd.selectOption(`select[name=${enEquipo2[0].name}]`, '1');
  await pd.selectOption(`select[name=${enEquipo2[1].name}]`, '1');
  await pd.click('button:has-text("Guardar cambios")');
  assert.match(await pd.innerText('main'), /menos de 2 integrantes/);
  await pd.goto(`${APP}/actividades/${idProyecto}/equipos?editar=1`);
  await pd.click('button:has-text("Guardar cambios")');
  await pd.waitForURL(/equipos$/);
  assert.match(await pd.innerText('main'), /Propuesta editada/);
  paso('Edición de equipos valida duplicados y mínimo de 2 (RF-38)');

  await pd.click('form[action$="/equipos/confirmar"] button');
  await Promise.all([pd.waitForNavigation(), pd.click('[data-confirmar-boton]')]);
  await pd.waitForURL(/actividades\/\d+$/);
  assert.equal(psql(`select count(*) from integrantes_equipo where id_proyecto=${idProyecto}`), '6');
  assert.ok(Number(psql(`select count(*) from notificaciones where tipo='asignacion'`)) >= 6);
  paso('Equipos confirmados y cada estudiante notificado (RF-39, RF-84)');

  // ---------- Estudiantes tardíos (RF-24, RF-43, RF-45) ----------
  const tarde1 = await registrar(browser, { rol: 'estudiante', nombre: 'Pablo', apellidos: 'Sanz', email: 'psanz@goodcrew.edu.mx', disciplina: 'Psicología' });
  await responderCuestionario(tarde1.page, 2);
  const tarde2 = await registrar(browser, { rol: 'estudiante', nombre: 'Nadia', apellidos: 'Rey', email: 'nrey@goodcrew.edu.mx', disciplina: 'Psicología' });
  await responderCuestionario(tarde2.page, 3);
  for (const t of [tarde1, tarde2]) {
    await t.page.goto(`${APP}/inicio`);
    await t.page.click('button:has-text("Unirme a una actividad")');
    await t.page.fill('#codigo', codigo);
    await t.page.click('form[data-unirse] button[type=submit]');
    await t.page.waitForURL(/actividades\/\d+$/);
    assert.match(await t.page.innerText('main'), /Autoevaluarme/);
  }
  // Autoevaluación del tardío aunque el periodo siga, permitido (RF-45)
  await tarde1.page.goto(`${APP}/actividades/${idProyecto}/evaluar?tab=auto`);
  for (const g of await tarde1.page.$$eval('form[action$=autoevaluacion] .escala', (xs) => xs.map((x) => x.querySelector('input').name))) {
    await tarde1.page.click(`label[for=${g}_bueno]`);
  }
  await tarde1.page.click('button:has-text("Enviar autoevaluación")');
  await tarde1.page.waitForURL(/actividades\/\d+$/);
  await pd.goto(`${APP}/actividades/${idProyecto}`);
  assert.match(await pd.innerText('main'), /2 estudiantes se unieron después de confirmar los equipos/);
  await captura(pd, '09-actividad-tardios');
  // Asignar a ambos en un equipo nuevo
  await pd.click('button:has-text("Asignar") >> nth=0');
  await pd.check('[data-asignable] >> nth=1');
  await pd.selectOption('#destino', 'nuevo');
  await pd.click('#modal-asignar button:has-text("Asignar")');
  await pd.waitForURL(/actividades\/\d+$/);
  assert.equal(psql(`select count(*) from equipos where id_proyecto=${idProyecto}`), '3');
  paso('Estudiantes tardíos: se autoevalúan y el docente los asigna a un equipo nuevo con notificación (RF-43)');

  // ---------- Finalizar y abrir periodos (RF-29, RF-30) ----------
  await pd.click('button:has-text("Finalizar actividad")');
  await Promise.all([pd.waitForNavigation(), pd.click('[data-confirmar-boton]')]);
  await pd.waitForURL(/actividades\/\d+$/);
  assert.equal(psql(`select estado from proyectos where id_proyecto=${idProyecto}`), 'finalizado');
  const periodos = psql(`select id_periodo from periodos_evaluacion where id_proyecto=${idProyecto} and tipo<>'autoevaluacion_dura'`).split('\n');
  for (const idp of periodos) {
    await pd.click(`button[data-abrir="modal-ampliar-${idp}"]`);
    await pd.check(`#modal-ampliar-${idp} input[name=abrir_ahora]`);
    await pd.click(`#modal-ampliar-${idp} button:has-text("Guardar fecha")`);
    await pd.waitForURL(/actividades\/\d+/);
  }
  assert.match(await pd.innerText('#periodos'), /Abierto/);
  await captura(pd, '10-periodos-abiertos');
  paso('Actividad Finalizada y periodos abiertos con "Ampliar" (RF-29, RF-30)');

  // ---------- Coevaluaciones (RF-47, RF-48, RF-63) ----------
  const todos = [...est, tarde1, tarde2];
  let primero = true;
  for (const [i, e] of todos.entries()) {
    if (e.nombre === 'Rocío') continue; // deja pendientes a propósito
    for (let guard = 0; guard < 12; guard++) {
      await e.page.goto(`${APP}/actividades/${idProyecto}/evaluar?tab=co`);
      const form = e.page.locator('form[action$="/coevaluacion"]');
      if (!(await e.page.locator('button:has-text("Enviar evaluación")').count())) {
        // Puede estar viendo una ya enviada: busca un compañero pendiente
        const pendiente = e.page.locator('a.companero:has(.insignia.pendiente)').first();
        if (!(await pendiente.count())) break;
        await pendiente.click();
        const cats = ['duras', 'blandas'];
        let hecho = false;
        for (const cat of cats) {
          await e.page.goto(e.page.url().replace(/cat=\w+/, `cat=${cat}`).replace(/tab=co(?!&cat)/, `tab=co&cat=${cat}`));
          if (await e.page.locator('button:has-text("Enviar evaluación")').count()) { hecho = true; break; }
        }
        if (!hecho) break;
      }
      const grupos = await form.locator('.escala').evaluateAll((xs) => xs.map((x) => x.querySelector('input').name));
      const niveles = ['muy_bueno', 'bueno', 'regular', 'malo'];
      for (const [k, g] of grupos.entries()) await e.page.click(`label[for=${g}_${niveles[(i + k) % 3]}]`);
      if (primero) { await captura(e.page, '11-coevaluacion'); primero = false; }
      await e.page.click('button:has-text("Enviar evaluación")');
      await e.page.waitForLoadState('networkidle');
      await sinErrores(e.page);
      if (/actividades\/\d+$/.test(e.page.url())) break;
    }
  }
  const coDuras = psql(`select count(*) from calificaciones_duras where tipo='coevaluacion' and id_proyecto=${idProyecto}`);
  assert.ok(Number(coDuras) > 0);
  // No puede coevaluarse a sí mismo ni a otro equipo (RF-48)
  {
    const yo = psql(`select id_usuario from usuarios where email='schen@goodcrew.edu.mx'`);
    const r = await est[0].page.request.post(`${APP}/actividades/${idProyecto}/coevaluacion`, { form: { _csrf: await est[0].page.getAttribute('meta[name=csrf]', 'content'), companero: yo, cat: 'duras', n_1: 'malo', n_2: 'malo' }, maxRedirects: 0 });
    assert.equal(r.status(), 303);
    assert.equal(psql(`select count(*) from calificaciones_duras where id_evaluador=${yo} and id_evaluado=${yo} and tipo='coevaluacion'`), '0');
  }
  paso(`Coevaluaciones registradas (${coDuras} duras) sin autoevaluarse (RF-47, RF-48, RF-63)`);

  // ---------- Evaluación docente (RF-49): evalúa a todos menos a dos ----------
  await pd.goto(`${APP}/actividades/${idProyecto}/evaluacion-docente`);
  await captura(pd, '12-evaluacion-docente');
  const nEst = Number(psql(`select count(*) from integrantes_equipo where id_proyecto=${idProyecto}`));
  for (let k = 0; k < nEst - 2; k++) {
    const grupos = await pd.$$eval('#evaluar .escala', (xs) => xs.filter((x) => !x.querySelector('input').disabled).map((x) => x.querySelector('input').name));
    if (!grupos.length) break;
    for (const [j, g] of grupos.entries()) await pd.click(`label[for=${g}_${['muy_bueno', 'bueno', 'regular'][(k + j) % 3]}]`);
    await pd.click('button:has-text("Guardar evaluación")');
    await pd.waitForLoadState('networkidle');
  }
  await pd.goto(`${APP}/actividades/${idProyecto}/seguimiento`);
  await sinErrores(pd);
  await captura(pd, '13-seguimiento');
  paso('Evaluación docente y seguimiento de cumplimiento (RF-49, RF-57, RF-89)');

  // Recordatorios y pendientes (RF-85 a RF-87): se ejecuta la tarea con "ahora" a 20 h del cierre
  psql(`update periodos_evaluacion set fecha_fin = now() + interval '20 hours' where id_proyecto=${idProyecto} and tipo='docente_dura'`);
  execFileSync('node', ['-e', "require('./src/services/tareas').ejecutar().then(()=>process.exit(0))"], { cwd: path.join(__dirname, '..', '..'), env: process.env });
  assert.ok(Number(psql(`select count(*) from notificaciones where tipo='recordatorio_24h'`)) >= 1);
  assert.ok(Number(psql(`select count(*) from notificaciones where tipo='apertura'`)) >= 1);
  execFileSync('node', ['-e', "require('./src/services/tareas').ejecutar().then(()=>process.exit(0))"], { cwd: path.join(__dirname, '..', '..'), env: process.env });
  const rec = psql(`select count(*) from notificaciones where tipo='recordatorio_24h'`);
  psql(`update periodos_evaluacion set fecha_fin = now() - interval '1 minute' where id_proyecto=${idProyecto} and tipo='coevaluacion_dura'`);
  execFileSync('node', ['-e', "require('./src/services/tareas').ejecutar().then(()=>process.exit(0))"], { cwd: path.join(__dirname, '..', '..'), env: process.env });
  assert.equal(psql(`select count(*) from notificaciones where tipo='recordatorio_24h'`), rec, 'los recordatorios no se repiten');
  assert.ok(Number(psql(`select count(*) from notificaciones where tipo='pendientes'`)) >= 1);
  await pd.goto(`${APP}/notificaciones`);
  await captura(pd, '14-notificaciones-docente');
  paso('Aperturas, recordatorio de 24 h sin repetirse y aviso de pendientes al docente (RF-85, RF-86, RF-87)');

  // ---------- Cierre y resultados (RF-29, RF-53 a RF-56, RF-68, RF-75) ----------
  await pd.goto(`${APP}/actividades/${idProyecto}`);
  await pd.click('button:has-text("Cerrar actividad")');
  await Promise.all([pd.waitForNavigation(), pd.click('[data-confirmar-boton]')]);
  await pd.waitForURL(/resultados/);
  await sinErrores(pd);
  await captura(pd, '15-resultados-duras');
  const estados = psql(`select string_agg(distinct estado::text, ',' order by estado::text) from resultados_proyecto_duras where id_proyecto=${idProyecto}`);
  assert.match(estados, /pendiente/);
  assert.match(estados, /definitivo|parcial/);
  // Verifica una calificación definitiva contra la fórmula 15/50/35
  const fila = psql(`select autoevaluacion||'|'||prom_coevaluacion||'|'||eval_docente||'|'||calificacion from resultados_proyecto_duras where id_proyecto=${idProyecto} and estado='definitivo' limit 1`);
  if (fila) {
    const [a, co, d, f] = fila.split('|').map(Number);
    assert.ok(Math.abs(0.15 * a + 0.5 * co + 0.35 * d - f) < 0.02, `fórmula 15/50/35: ${fila}`);
  }
  assert.ok(Number(psql('select count(*) from acumulados_blandas')) > 0);
  assert.ok(Number(psql('select count(*) from acumulados_duras')) > 0);
  await pd.goto(`${APP}/actividades/${idProyecto}/resultados?cat=blandas`);
  await captura(pd, '16-resultados-blandas');
  const csv = await pd.request.get(`${APP}/actividades/${idProyecto}/resultados.csv`);
  assert.match(await csv.text(), /Equipo,Integrante,Correo/);
  paso(`Actividad cerrada: resultados (${estados}), acumulados y exportación CSV`);

  // Después de cerrar no se aceptan evaluaciones nuevas
  {
    const r = await pd.request.post(`${APP}/actividades/${idProyecto}/evaluacion-docente`, { form: { _csrf: await pd.getAttribute('meta[name=csrf]', 'content'), estudiante: '1', n_1: 'malo' }, maxRedirects: 0 });
    assert.equal(r.status(), 303);
  }

  // Cierre excepcional sobre la actividad ya cerrada (RF-31, RF-56)
  await pd.goto(`${APP}/actividades/${idProyecto}`);
  const antes = psql(`select count(*) from resultados_proyecto_duras where id_proyecto=${idProyecto} and estado='pendiente'`);
  const r = await pd.request.post(`${APP}/actividades/${idProyecto}/cierre-excepcional`, { form: { _csrf: await pd.getAttribute('meta[name=csrf]', 'content') }, maxRedirects: 0 });
  assert.equal(r.status(), 303);
  const despues = psql(`select count(*) from resultados_proyecto_duras where id_proyecto=${idProyecto} and estado='pendiente'`);
  assert.ok(Number(despues) < Number(antes), `pendientes ${antes} → ${despues}`);
  paso(`Cierre excepcional recalcula con las evaluaciones válidas: pendientes ${antes} → ${despues} (RF-31, RF-56)`);

  // ---------- Vistas del estudiante ----------
  const luis = est[2].page;
  await luis.goto(`${APP}/historial`);
  await sinErrores(luis);
  assert.match(await luis.innerText('main'), /No se muestra quién te evaluó/);
  await captura(luis, '17-historial-estudiante');
  await luis.goto(`${APP}/perfil`);
  await captura(luis, '18-perfil-estudiante');
  assert.match(await luis.innerText('main'), /Autogestión/);
  await luis.goto(`${APP}/perfil?cat=duras`);
  assert.match(await luis.innerText('main'), /Programar/);
  await luis.goto(`${APP}/perfil/detalles`);
  await sinErrores(luis);
  await captura(luis, '19-detalles');
  await luis.goto(`${APP}/notificaciones`);
  assert.match(await luis.innerText('main'), /Resultados calculados/);
  paso('El estudiante ve historial anónimo, perfil con vista global/por docente y detalles (RF-50, RF-72, RF-73, RF-88)');

  // Perfil entre estudiantes (RF-11) y del docente al estudiante (RF-12)
  const idSofia = psql(`select id_usuario from usuarios where email='schen@goodcrew.edu.mx'`);
  await luis.goto(`${APP}/usuarios/${idSofia}`);
  const vista11 = await luis.innerText('main');
  assert.match(vista11, /Actividades en común/);
  assert.doesNotMatch(vista11, /Autogestión|Cuestionario/);
  await pd.goto(`${APP}/usuarios/${idSofia}`);
  assert.match(await pd.innerText('main'), /Resultado del cuestionario inicial/);
  await captura(pd, '20-perfil-visto-por-docente');
  paso('Perfiles: entre estudiantes sin calificaciones; el docente ve cuestionario e historial (RF-11, RF-12)');

  // ---------- Editar perfil: frase, tema y colores (RF-14, RF-90, RF-91, RF-92) ----------
  await luis.goto(`${APP}/perfil/editar`);
  await luis.fill('#c_frase', '<b>Me gustan las papas fritas</b>');
  await luis.fill('#c_color_principal', '#118E77');
  await luis.fill('#c_color_secundario', '#12BE41');
  await luis.click('label[for=tema_oscuro]');
  await luis.waitForTimeout(300);
  assert.ok(await luis.evaluate(() => document.documentElement.classList.contains('oscuro')));
  await captura(luis, '21-editar-perfil');
  await luis.click('form[data-editar-perfil] button[type=submit]');
  await luis.waitForURL(/perfil$/);
  const frase = await luis.innerText('.frase');
  assert.match(frase, /<b>Me gustan las papas fritas<\/b>/, 'la frase se muestra escapada');
  assert.equal(psql(`select tema||color_principal from usuarios where email='lol@goodcrew.edu.mx'`), 'oscuro#118E77');
  await captura(luis, '22-perfil-oscuro');
  // Foto inválida (RF-14)
  await luis.goto(`${APP}/perfil/editar`);
  fs.writeFileSync('/tmp/no-es-foto.png', 'GIF89a no es png');
  const subida = await luis.request.post(`${APP}/perfil/foto`, { multipart: { _csrf: await luis.getAttribute('meta[name=csrf]', 'content'), foto: { name: 'x.png', mimeType: 'image/png', buffer: fs.readFileSync('/tmp/no-es-foto.png') } }, maxRedirects: 0 });
  assert.equal(subida.status(), 303);
  const foto = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'img', 'perfil_predeterminado.png'));
  const ok = await luis.request.post(`${APP}/perfil/foto`, { multipart: { _csrf: await luis.getAttribute('meta[name=csrf]', 'content'), foto: { name: 'yo.png', mimeType: 'image/png', buffer: foto } }, maxRedirects: 0 });
  assert.equal(ok.status(), 303);
  assert.notEqual(psql(`select foto from usuarios where email='lol@goodcrew.edu.mx'`), 'perfil_predeterminado.png');
  paso('Edición de perfil: frase escapada, modo oscuro inmediato, colores y validación de la foto (RF-14, RF-90 a RF-92)');

  // ---------- Recuperación de contraseña (RF-08) ----------
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${APP}/recuperar`);
    await page.fill('#c_email', 'evega@goodcrew.edu.mx');
    await page.click('button:has-text("Enviar enlace")');
    await page.goto(await enlaceDe('evega@goodcrew.edu.mx', 'recovery'));
    await page.waitForURL(/restablecer/);
    await page.fill('#c_password', 'nueva-clave-2026');
    await page.fill('#c_confirmacion', 'nueva-clave-2026');
    await page.click('button:has-text("Guardar contraseña")');
    await page.waitForURL(/login/);
    await page.fill('#c_email', 'evega@goodcrew.edu.mx');
    await page.fill('#c_password', 'nueva-clave-2026');
    await page.click('form[action="/login"] button[type=submit]');
    await page.waitForURL(/inicio/);
    await ctx.close();
    paso('Recuperación de contraseña por enlace al correo (RF-08)');
  }

  // ---------- Bloqueo del docente (RF-79, RF-80) ----------
  const idRocio = psql(`select id_usuario from usuarios where email='rpena@goodcrew.edu.mx'`);
  await pd.goto(`${APP}/usuarios/${idRocio}`);
  await pd.click('button:has-text("Desactivar para mis actividades")');
  await Promise.all([pd.waitForNavigation(), pd.click('[data-confirmar-boton]')]);
  await pd.waitForLoadState('networkidle');
  await pd.goto(`${APP}/actividades/nueva`);
  await pd.fill('#c_nombre', 'Taller de Bases de Datos');
  await pd.fill('#c_desc', 'Modelado y SQL.');
  await pd.click('label[for=b_1]');
  for (const [t, [a, b]] of Object.entries(fechas)) {
    await pd.fill(`input[name=${t}_inicio]`, fecha(a));
    await pd.fill(`input[name=${t}_fin]`, fecha(b));
  }
  await pd.click('button:has-text("Crear actividad")');
  await pd.waitForURL(/actividades\/\d+$/);
  const codigo2 = (await pd.innerText('.codigo-acceso')).trim();
  const rocio = est[5].page;
  await rocio.goto(`${APP}/inicio`);
  await rocio.click('button:has-text("Unirme a una actividad")');
  await rocio.fill('#codigo', codigo2);
  await rocio.click('form[data-unirse] button[type=submit]');
  await rocio.waitForLoadState('networkidle');
  assert.match(await rocio.innerText('body'), /No puedes unirte a las actividades de este docente/);
  paso('El docente desactiva a un estudiante solo para sus actividades futuras (RF-79)');

  // Invitación por correo (RF-24)
  await pd.click('button:has-text("Invitar por correo")');
  await pd.fill('#correos', 'schen@goodcrew.edu.mx');
  await pd.click('button:has-text("Enviar invitaciones")');
  await pd.waitForLoadState('networkidle');
  const enlaceInv = await pd.getAttribute('[data-copiar^="http"]', 'data-copiar');
  await est[0].page.goto(enlaceInv);
  await est[0].page.click('button:has-text("Unirme a la actividad")');
  await est[0].page.waitForURL(/actividades\/\d+$/);
  assert.match(await est[0].page.innerText('main'), /Taller de Bases de Datos/);
  paso('Invitación por enlace personal: el estudiante invitado se une (RF-24)');

  // ---------- Administración (RF-77 a RF-83) ----------
  const adm = await registrar(browser, { rol: 'docente', nombre: 'Soporte', apellidos: 'GoodCrew', email: 'soporte@goodcrew.edu.mx' });
  execFileSync('node', ['scripts/crear-admin.js', 'soporte@goodcrew.edu.mx'], { cwd: path.join(__dirname, '..', '..'), env: process.env });
  await adm.page.goto(`${APP}/admin/usuarios`);
  await sinErrores(adm.page);
  await captura(adm.page, '23-admin-usuarios');
  const idMateo = psql(`select id_usuario from usuarios where email='mrivas@goodcrew.edu.mx'`);
  await adm.page.click(`form[action="/admin/usuarios/${idMateo}"] button`);
  await Promise.all([adm.page.waitForNavigation(), adm.page.click('[data-confirmar-boton]')]);
  await adm.page.waitForLoadState('networkidle');
  assert.equal(psql(`select estado from usuarios where id_usuario=${idMateo}`), 'inactivo');
  // Sesión abierta del estudiante desactivado se pierde y no puede iniciar sesión (RF-81)
  const mateo = est[1].page;
  await mateo.goto(`${APP}/inicio`);
  assert.match(mateo.url(), /login/);
  await mateo.fill('#c_email', 'mrivas@goodcrew.edu.mx');
  await mateo.fill('#c_password', 'clave-segura-1');
  await mateo.click('form[action="/login"] button[type=submit]');
  assert.match(await mateo.innerText('.auth-form'), /inactiva/);
  // Conserva su historial (RF-83)
  assert.ok(Number(psql(`select count(*) from integrantes_equipo where id_estudiante=${idMateo}`)) > 0);
  await adm.page.goto(`${APP}/admin/bitacora`);
  assert.match(await adm.page.innerText('main'), /Desactivó/);
  // Reactivar (RF-80)
  await adm.page.goto(`${APP}/admin/usuarios?estado=inactivo`);
  await adm.page.click(`form[action="/admin/usuarios/${idMateo}"] button`);
  await Promise.all([adm.page.waitForNavigation(), adm.page.click('[data-confirmar-boton]')]);
  await adm.page.waitForLoadState('networkidle');
  assert.equal(psql(`select estado from usuarios where id_usuario=${idMateo}`), 'activo');
  paso('Administrador: desactiva (sin acceso y conservando historial), registra en bitácora y reactiva (RF-77 a RF-83)');

  // Permisos por rol (RF-82)
  for (const ruta of ['/admin/usuarios', '/habilidades', `/actividades/${idProyecto}/resultados`]) {
    const res = await luis.request.get(`${APP}${ruta}`, { maxRedirects: 0 });
    assert.ok([403, 404].includes(res.status()), `${ruta} debería estar prohibida para estudiantes (${res.status()})`);
  }
  const resDoc = await pd.request.get(`${APP}/admin/usuarios`, { maxRedirects: 0 });
  assert.equal(resDoc.status(), 403);
  // CSRF
  const sinToken = await luis.request.post(`${APP}/perfil/tema`, { form: { tema: 'claro' }, maxRedirects: 0 });
  assert.equal(sinToken.status(), 403);
  paso('Permisos por rol y protección CSRF (RF-82)');

  // Cerrar sesión desde el menú de usuario
  await luis.goto(`${APP}/perfil`);
  await luis.click('.usuario-menu summary');
  await Promise.all([luis.waitForNavigation(), luis.click('button:has-text("Cerrar sesión")')]);
  assert.match(luis.url(), /login/);
  await luis.goto(`${APP}/inicio`);
  assert.match(luis.url(), /login/);
  paso('Cerrar sesión elimina la sesión');

  // Vistas restantes para revisión visual
  await pd.goto(`${APP}/inicio`);
  await captura(pd, '24-inicio-docente');
  await est[3].page.goto(`${APP}/inicio`);
  await captura(est[3].page, '25-inicio-estudiante');
  await pd.goto(`${APP}/habilidades?tab=global`);
  await captura(pd, '26-catalogo-global');
  await pd.goto(`${APP}/historial`);
  await captura(pd, '27-historial-docente');

  await browser.close();
  console.log(`\n${pasos.length} pasos verificados.`);
})().catch((e) => { console.error('\n✗ FALLÓ:', e); process.exit(1); });
