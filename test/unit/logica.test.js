'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { valorDeNivel, etiquetaPromedio, redondear2 } = require('../../src/logic/escala');
const { calificacionDura, resultadosCuestionario, calificacionBlanda, acumuladoDura, promedio } = require('../../src/logic/calificaciones');
const { tamanosEquipos, validarEdicion, validarEstricta, generarRespaldo } = require('../../src/logic/equipos');
const v = require('../../src/logic/validacion');

test('RF-44: escala de cuatro niveles con mínimo 25', () => {
  assert.equal(valorDeNivel('muy_bueno'), 100);
  assert.equal(valorDeNivel('bueno'), 75);
  assert.equal(valorDeNivel('regular'), 50);
  assert.equal(valorDeNivel('malo'), 25);
  assert.throws(() => valorDeNivel('cero'));
});

test('Etiquetas de promedio sobre el valor redondeado', () => {
  assert.equal(etiquetaPromedio(100), 'Muy bueno');
  assert.equal(etiquetaPromedio(88), 'Muy bueno');
  assert.equal(etiquetaPromedio(87.08), 'Bueno');
  assert.equal(etiquetaPromedio(87.5), 'Muy bueno');
  assert.equal(etiquetaPromedio(63), 'Bueno');
  assert.equal(etiquetaPromedio(62.4), 'Regular');
  assert.equal(etiquetaPromedio(38), 'Regular');
  assert.equal(etiquetaPromedio(37), 'Malo');
  assert.equal(etiquetaPromedio(25), 'Malo');
});

test('RF-53: 15% auto + 50% co + 35% docente (casos de la vista de resultados)', () => {
  // El promedio de coevaluaciones se usa sin redondear (250/3 = 83.33…, 275/3 = 91.66…).
  assert.deepEqual(calificacionDura({ auto: 100, co: 250 / 3, docente: 100 }), { calificacion: 91.67, estado: 'definitivo' });
  assert.deepEqual(calificacionDura({ auto: 100, co: 275 / 3, docente: 75 }), { calificacion: 87.08, estado: 'definitivo' });
});

test('RF-54: sin coevaluaciones, 30% auto + 70% docente y parcial', () => {
  assert.deepEqual(calificacionDura({ auto: 50, co: null, docente: 75 }), { calificacion: 67.5, estado: 'parcial' });
});

test('RF-55: sin autoevaluación, 58.82% co + 41.18% docente y parcial', () => {
  assert.deepEqual(calificacionDura({ auto: null, co: 58.33, docente: 50 }), { calificacion: 54.9, estado: 'parcial' });
  assert.deepEqual(calificacionDura({ auto: null, co: null, docente: 75 }), { calificacion: 75, estado: 'parcial' });
});

test('RF-55: sin evaluación docente queda pendiente', () => {
  assert.deepEqual(calificacionDura({ auto: 75, co: 75, docente: null }), { calificacion: null, estado: 'pendiente' });
});

test('RF-56: cierre excepcional reparte pesos; sin puntuaciones queda pendiente', () => {
  const r = calificacionDura({ auto: 75, co: 75, docente: null }, { cierreExcepcional: true });
  assert.deepEqual(r, { calificacion: 75, estado: 'parcial' });
  const r2 = calificacionDura({ auto: 100, co: 50, docente: null }, { cierreExcepcional: true });
  assert.equal(r2.calificacion, redondear2((100 * 0.15 + 50 * 0.5) / 0.65));
  assert.deepEqual(calificacionDura({}, { cierreExcepcional: true }), { calificacion: null, estado: 'pendiente' });
});

test('RF-60: conversión del cuestionario a 0–100 y a 25–100', () => {
  const dominio = new Map([[1, 1], [2, 1], [3, 2]]);
  const r = resultadosCuestionario([{ id_reactivo: 1, valor: 5 }, { id_reactivo: 2, valor: 4 }, { id_reactivo: 3, valor: 1 }], dominio);
  assert.deepEqual(r[0], { id_blanda: 1, promedio: 4.5, puntuacion: 87.5, valor: 90.63 });
  assert.deepEqual(r[1], { id_blanda: 2, promedio: 1, puntuacion: 0, valor: 25 });
});

test('RF-68 y RF-70: 20% cuestionario + 80% promedio de proyectos (vista de detalles)', () => {
  assert.deepEqual(calificacionBlanda(81.25, [70, 80]), { valor: 76.25, estado: 'definitivo', promedioProyectos: 75 });
  assert.equal(calificacionBlanda(72.5, [62, 70]).valor, 67.3);
  assert.equal(calificacionBlanda(87.5, [78, 88]).valor, 83.9);
  assert.deepEqual(calificacionBlanda(65, []), { valor: 65, estado: 'inicial', promedioProyectos: null });
});

test('RF-75: acumulado de duras es el promedio de los proyectos', () => {
  assert.deepEqual(acumuladoDura([{ calificacion: 80, estado: 'definitivo' }, { calificacion: 70, estado: 'parcial' }, { calificacion: null, estado: 'pendiente' }]), { valor: 75, estado: 'parcial' });
  assert.deepEqual(acumuladoDura([]), { valor: null, estado: 'pendiente' });
  assert.equal(promedio([null, 50, 100]), 75);
});

test('RF-36: tamaños con la menor diferencia y mínimo 2', () => {
  assert.deepEqual(tamanosEquipos(11, 4), [4, 4, 3]);
  assert.deepEqual(tamanosEquipos(13, 4), [4, 3, 3, 3]);
  assert.deepEqual(tamanosEquipos(12, 4), [4, 4, 4]);
  assert.deepEqual(tamanosEquipos(5, 4), [3, 2]);
  assert.deepEqual(tamanosEquipos(3, 2), [3]);
  assert.deepEqual(tamanosEquipos(2, 5), [2]);
  assert.throws(() => tamanosEquipos(1, 2));
  assert.throws(() => tamanosEquipos(10, 1));
  for (let n = 2; n < 60; n++) for (let k = 2; k < 9; k++) {
    const t = tamanosEquipos(n, k);
    assert.equal(t.reduce((s, x) => s + x, 0), n);
    assert.ok(Math.min(...t) >= 2);
    assert.ok(Math.max(...t) - Math.min(...t) <= 1);
  }
});

test('RF-35 y RF-38: validación de propuestas', () => {
  const p = [1, 2, 3, 4, 5];
  assert.equal(validarEstricta([[1, 2, 3], [4, 5]], p, 4).valida, true);
  assert.equal(validarEstricta([[1, 2, 3], [3, 4, 5]], p, 4).valida, false);
  assert.equal(validarEstricta([[1, 2, 3, 4], [5]], p, 4).valida, false);
  assert.equal(validarEstricta([[1, 2], [4, 5]], p, 4).valida, false);
  assert.equal(validarEdicion([[1, 2, 3, 4], [5]], p).valida, false);
  assert.equal(validarEdicion([[1, 2, 3, 4, 5]], p).valida, true);
  assert.equal(validarEdicion([[1, 2], [9, 3]], p).valida, false);
});

test('RF-41: el respaldo produce una propuesta válida y equilibrada', () => {
  const est = Array.from({ length: 11 }, (_, i) => ({ id: i + 1, duras: { a: 25 + (i * 7) % 76, b: 100 - (i * 5) % 70 }, blandas: { 1: 40 + i * 5 } }));
  const eq = generarRespaldo(est, 4);
  assert.equal(validarEstricta(eq, est.map((e) => e.id), 4).valida, true);
  const media = (ids, h) => ids.reduce((s, id) => s + est[id - 1].duras[h], 0) / ids.length;
  const medias = eq.map((ids) => media(ids, 'a'));
  assert.ok(Math.max(...medias) - Math.min(...medias) < 20, 'promedios de equipos parecidos');
});

test('Validaciones de registro y perfil', () => {
  assert.equal(v.validarEmail('lol@goodcrew').error, 'Escribe un correo con formato válido (usuario@dominio.com).');
  assert.equal(v.validarEmail(' Lol@GoodCrew.edu.mx ').valor, 'lol@goodcrew.edu.mx');
  assert.equal(v.validarTelefono('55 1234 5678').valor, '5512345678');
  assert.ok(v.validarTelefono('1234').error);
  assert.equal(v.validarTelefono('').valor, null);
  assert.ok(v.validarPassword('1234567').error);
  assert.equal(v.validarPassword('12345678').valor, '12345678');
  assert.ok(v.validarFrase('x'.repeat(151)).error);
  assert.equal(v.validarFrase('<b>hola</b>').valor, '<b>hola</b>');
  assert.equal(v.validarColor('#118e77').valor, '#118E77');
  assert.ok(v.validarColor('118E77').error);
});

test('RF-92: texto legible sobre cada color', () => {
  assert.equal(v.textoLegible('#5046E5'), '#FFFFFF');
  assert.equal(v.textoLegible('#F97316'), '#111827');
  assert.equal(v.textoLegible('#FFFFFF'), '#111827');
  assert.equal(v.textoLegible('#000000'), '#FFFFFF');
});

test('RF-14: tipo de foto por contenido y tamaño máximo', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(10)]);
  assert.equal(v.validarFoto({ datos: png }).valor.mime, 'image/png');
  assert.ok(v.validarFoto({ datos: Buffer.from('GIF89a....') }).error.includes('JPG, PNG o WebP'));
  assert.ok(v.validarFoto({ datos: Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]) }).error.includes('5 MB'));
});

test('Código de acceso de 8 caracteres sin caracteres ambiguos', () => {
  for (let i = 0; i < 50; i++) assert.match(v.generarCodigoAcceso(), /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal(v.normalizarCodigo(' h4t8-pz2c '), 'H4T8PZ2C');
});
