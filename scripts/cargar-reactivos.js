'use strict';
/*
 * Carga los 45 reactivos del BESSI-45 en español desde el archivo autorizado del instrumento (RF-58).
 * El archivo es un CSV con encabezado: id_reactivo,texto,id_blanda
 *   id_blanda: 1 Autogestión, 2 Interacción social, 3 Cooperación, 4 Resiliencia emocional, 5 Innovación
 * El texto se guarda tal cual, sin modificar su redacción.
 * Uso: node scripts/cargar-reactivos.js ruta/al/archivo.csv
 */
const fs = require('node:fs');
const { validarConfig } = require('../src/config');
const { db } = require('../src/supabase/rest');

function leerCsv(texto) {
  const filas = [];
  let campo = '';
  let fila = [];
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (comillas) {
      if (ch === '"' && texto[i + 1] === '"') { campo += '"'; i++; } else if (ch === '"') comillas = false; else campo += ch;
    } else if (ch === '"') comillas = true;
    else if (ch === ',') { fila.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && texto[i + 1] === '\n') i++;
      fila.push(campo); campo = '';
      if (fila.some((x) => x !== '')) filas.push(fila);
      fila = [];
    } else campo += ch;
  }
  if (campo || fila.length) { fila.push(campo); filas.push(fila); }
  return filas;
}

async function main() {
  const ruta = process.argv[2];
  if (!ruta) throw new Error('Uso: node scripts/cargar-reactivos.js reactivos.csv');
  const faltan = validarConfig().filter((f) => !f.startsWith('SESSION_SECRET'));
  if (faltan.length) throw new Error('Faltan variables de entorno: ' + faltan.join(', '));
  const filas = leerCsv(fs.readFileSync(ruta, 'utf8').replace(/^﻿/, ''));
  const [cab, ...datos] = filas;
  if (cab.map((x) => x.trim()).join(',') !== 'id_reactivo,texto,id_blanda') throw new Error('El encabezado debe ser: id_reactivo,texto,id_blanda');
  const reactivos = datos.map(([id, texto, blanda]) => ({ id_reactivo: Number(id), texto, id_blanda: Number(blanda) }));
  const ids = new Set(reactivos.map((r) => r.id_reactivo));
  if (reactivos.length !== 45 || ids.size !== 45 || [...ids].some((i) => i < 1 || i > 45)) throw new Error('Se esperan exactamente 45 reactivos con id del 1 al 45.');
  if (reactivos.some((r) => !r.texto || r.id_blanda < 1 || r.id_blanda > 5)) throw new Error('Cada reactivo necesita texto e id_blanda del 1 al 5.');
  await db.insert('reactivos_bessi', reactivos, { upsert: true, onConflict: 'id_reactivo' });
  console.log('Se cargaron los 45 reactivos.');
}

main().catch((e) => { console.error(e.message); process.exit(1); });
