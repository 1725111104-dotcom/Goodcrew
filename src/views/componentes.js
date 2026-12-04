'use strict';
// Componentes reutilizables de la interfaz.
const { html, seguro } = require('../http/html');
const { icono } = require('./iconos');
const { NIVELES, etiquetaPromedio, claveEtiqueta } = require('../logic/escala');
const { iniciales, nombreCompleto } = require('../services/comun');

const FOTO_PREDETERMINADA = 'perfil_predeterminado.png';

function avatar(u, clase = '') {
  if (!u) return html`<span class="avatar ${clase}">?</span>`;
  if (u.foto && u.foto !== FOTO_PREDETERMINADA) {
    return html`<img class="avatar ${clase}" src="/foto/${u.id_usuario}?v=${encodeURIComponent(u.foto.slice(-12))}" alt="Foto de ${nombreCompleto(u)}">`;
  }
  return html`<span class="avatar ${clase} c${Number(u.id_usuario) % 6}" aria-hidden="true">${iniciales(u)}</span>`;
}

function insignia(texto, clase = '') {
  return html`<span class="insignia ${clase}">${texto}</span>`;
}

const ETIQ_ESTADO_RES = { inicial: 'inicial', pendiente: 'pendiente', parcial: 'parcial', definitivo: 'definitivo' };
const insigniaEstado = (estado) => insignia(ETIQ_ESTADO_RES[estado] || estado, estado);

function insigniaProyecto(estado) {
  const t = { activo: 'Activa', finalizado: 'Finalizada', cerrado: 'Cerrada' }[estado] || estado;
  return insignia(t, { activo: 'activo', finalizado: 'finalizado', cerrado: '' }[estado]);
}

// Valor con nivel: "Bueno · 75"
function insigniaValor(valor) {
  if (valor === null || valor === undefined) return insignia('—');
  const et = etiquetaPromedio(valor);
  return insignia(`${et} · ${Math.round(valor)}`, claveEtiqueta(et));
}

const num = (v, dec = 2) => (v === null || v === undefined ? '—' : Number(v).toFixed(dec));
const entero = (v) => (v === null || v === undefined ? '—' : String(Math.round(Number(v))));

function alerta(tipo, contenido, iconoNombre) {
  const ic = iconoNombre || { error: 'alerta', aviso: 'alerta', exito: 'check', info: 'info' }[tipo];
  return html`<div class="alerta ${tipo}" role="${tipo === 'error' ? 'alert' : 'status'}">${icono(ic)}<div>${contenido}</div></div>`;
}

function erroresForm(errores) {
  if (!errores) return '';
  const lista = Array.isArray(errores) ? errores : Object.values(errores);
  if (!lista.length) return '';
  if (lista.length === 1) return alerta('error', lista[0]);
  return alerta('error', html`Revisa los datos:<ul>${lista.map((e) => html`<li>${e}</li>`)}</ul>`);
}

function csrf(ctx) {
  return html`<input type="hidden" name="_csrf" value="${ctx.sesion ? ctx.sesion.csrf : ''}">`;
}

// Campo de formulario con etiqueta, error y ayuda.
function campo({ nombre, etiqueta, tipo = 'text', valor = '', requerido = false, error, ayuda, atributos = '', iconoNombre, id }) {
  const idc = id || `c_${nombre}`;
  const control = html`<input type="${tipo}" id="${idc}" name="${nombre}" value="${valor ?? ''}" ${requerido ? seguro('required') : ''} ${seguro(atributos)}>`;
  return html`<div class="campo ${error ? 'error' : ''}">
    <label for="${idc}">${etiqueta}${requerido ? html`<span class="req">*</span>` : ''}</label>
    ${iconoNombre ? html`<div class="con-icono">${icono(iconoNombre)}${control}${tipo === 'password' ? html`<button type="button" class="ojo" data-ver-clave aria-label="Mostrar contraseña">${icono('ojo')}</button>` : ''}</div>` : control}
    ${error ? html`<span class="mensaje-error">${error}</span>` : ''}
    ${ayuda && !error ? html`<span class="ayuda">${ayuda}</span>` : ''}
  </div>`;
}

// Escala de cuatro niveles como botones de opción (RF-44).
function escala(nombre, seleccionado, { deshabilitado = false, requerido = true } = {}) {
  return html`<div class="escala" role="radiogroup">${NIVELES.map((n, i) => {
    const id = `${nombre}_${n.clave}`;
    return html`<input type="radio" id="${id}" name="${nombre}" value="${n.clave}" ${seleccionado === n.clave ? seguro('checked') : ''} ${deshabilitado ? seguro('disabled') : ''} ${requerido && i === 0 ? seguro('required') : ''}><label for="${id}">${n.etiqueta}</label>`;
  })}</div>`;
}

function encabezado(titulo, iconoNombre, acciones = '') {
  return html`<header class="encabezado">
    <button type="button" class="boton-menu-movil" data-menu aria-label="Abrir menú">${icono('menu')}</button>
    <div class="icono">${icono(iconoNombre)}</div>
    <h1>${titulo}</h1>
    ${acciones ? html`<div class="acciones">${acciones}</div>` : ''}
  </header>`;
}

function barraHabilidad(fila) {
  const v = fila.valor;
  const ancho = v === null || v === undefined ? 0 : Math.max(4, Math.min(100, Number(v)));
  return html`<div class="hab-fila">
    <div class="cabeza"><strong>${fila.nombre}</strong>${v !== null && v !== undefined ? insignia(etiquetaPromedio(v)) : ''}${insigniaEstado(fila.estado)}</div>
    <div class="hab-barra ${v === null || v === undefined ? 'vacia' : ''}"><span style="width:${ancho}%">${v === null || v === undefined ? 'Sin datos' : Math.round(v)}</span></div>
  </div>`;
}

const notaEscala = 'Escala 25–100 · 88–100 Muy bueno · 63–87 Bueno · 38–62 Regular · 25–37 Malo';

module.exports = {
  avatar, insignia, insigniaEstado, insigniaProyecto, insigniaValor, num, entero, alerta, erroresForm, csrf, campo, escala,
  encabezado, barraHabilidad, notaEscala, icono,
};
