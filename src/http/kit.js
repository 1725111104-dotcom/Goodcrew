'use strict';
// Mini framework HTTP sin dependencias: rutas, cookies, cuerpos (urlencoded, JSON, multipart) y archivos estáticos.
const fs = require('node:fs');
const path = require('node:path');

const LIMITE_CUERPO = 6 * 1024 * 1024; // 6 MB (las fotos de perfil tienen máximo 5 MB)

class ErrorHttp extends Error {
  constructor(estado, mensaje) {
    super(mensaje);
    this.estado = estado;
  }
}

class Router {
  constructor() {
    this.rutas = [];
  }
  agregar(metodo, patron, ...manejadores) {
    const claves = [];
    const regex = new RegExp(
      '^' +
        patron.replace(/\/:([A-Za-z_]+)/g, (_, k) => {
          claves.push(k);
          return '/([^/]+)';
        }) +
        '/?$'
    );
    this.rutas.push({ metodo, regex, claves, manejadores });
  }
  get(p, ...m) { this.agregar('GET', p, ...m); }
  post(p, ...m) { this.agregar('POST', p, ...m); }
  buscar(metodo, ruta) {
    for (const r of this.rutas) {
      if (r.metodo !== metodo) continue;
      const m = ruta.match(r.regex);
      if (m) {
        const params = {};
        r.claves.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
        return { manejadores: r.manejadores, params };
      }
    }
    return null;
  }
}

function leerCookies(cabecera) {
  const out = {};
  if (!cabecera) return out;
  for (const parte of cabecera.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    const k = parte.slice(0, i).trim();
    try { out[k] = decodeURIComponent(parte.slice(i + 1).trim()); } catch { out[k] = parte.slice(i + 1).trim(); }
  }
  return out;
}

function leerCuerpoCrudo(req) {
  return new Promise((resolve, reject) => {
    const trozos = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > LIMITE_CUERPO) {
        reject(new ErrorHttp(413, 'El archivo o formulario supera el tamaño permitido.'));
        req.destroy();
        return;
      }
      trozos.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(trozos)));
    req.on('error', reject);
  });
}

function agregarCampo(obj, k, v) {
  if (k.endsWith('[]')) {
    const kk = k.slice(0, -2);
    (obj[kk] = obj[kk] || []).push(v);
  } else if (obj[k] !== undefined) {
    obj[k] = [].concat(obj[k], v);
  } else {
    obj[k] = v;
  }
}

function parsearUrlencoded(texto) {
  const out = {};
  const sp = new URLSearchParams(texto);
  for (const [k, v] of sp) agregarCampo(out, k, v);
  return out;
}

// Analiza multipart/form-data. Devuelve { campos, archivos: { nombreCampo: {nombre, tipo, datos} } }
function parsearMultipart(buffer, tipoContenido) {
  const m = tipoContenido.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!m) throw new ErrorHttp(400, 'Formulario inválido.');
  const limite = Buffer.from('--' + (m[1] || m[2]));
  const campos = {};
  const archivos = {};
  let pos = buffer.indexOf(limite);
  while (pos !== -1) {
    pos += limite.length;
    if (buffer.slice(pos, pos + 2).toString() === '--') break;
    pos += 2; // CRLF
    const finCabeceras = buffer.indexOf('\r\n\r\n', pos);
    if (finCabeceras < 0) break;
    const cabeceras = buffer.slice(pos, finCabeceras).toString('utf8');
    const siguiente = buffer.indexOf(limite, finCabeceras + 4);
    if (siguiente < 0) break;
    const datos = buffer.slice(finCabeceras + 4, siguiente - 2);
    const nombre = (cabeceras.match(/name="([^"]*)"/i) || [])[1];
    const archivo = cabeceras.match(/filename="([^"]*)"/i);
    const tipo = (cabeceras.match(/content-type:\s*([^\r\n]+)/i) || [])[1];
    if (nombre) {
      if (archivo) {
        if (archivo[1] && datos.length > 0) archivos[nombre] = { nombre: archivo[1], tipo: (tipo || '').trim(), datos };
      } else {
        agregarCampo(campos, nombre, datos.toString('utf8'));
      }
    }
    pos = siguiente;
  }
  return { campos, archivos };
}

async function leerCuerpo(req) {
  const tipo = req.headers['content-type'] || '';
  if (req.method === 'GET' || req.method === 'HEAD') return { cuerpo: {}, archivos: {} };
  const crudo = await leerCuerpoCrudo(req);
  if (tipo.startsWith('application/x-www-form-urlencoded')) return { cuerpo: parsearUrlencoded(crudo.toString('utf8')), archivos: {} };
  if (tipo.startsWith('application/json')) {
    try { return { cuerpo: JSON.parse(crudo.toString('utf8') || '{}'), archivos: {} }; } catch { throw new ErrorHttp(400, 'JSON inválido.'); }
  }
  if (tipo.startsWith('multipart/form-data')) {
    const { campos, archivos } = parsearMultipart(crudo, tipo);
    return { cuerpo: campos, archivos };
  }
  return { cuerpo: {}, archivos: {} };
}

const TIPOS_MIME = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function servirEstatico(raiz, req, res) {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/static/')) return false;
  const relativa = decodeURIComponent(url.pathname.slice('/static/'.length));
  const archivo = path.normalize(path.join(raiz, relativa));
  if (!archivo.startsWith(raiz + path.sep)) {
    res.writeHead(403).end();
    return true;
  }
  fs.stat(archivo, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('No encontrado');
      return;
    }
    res.writeHead(200, {
      'Content-Type': TIPOS_MIME[path.extname(archivo).toLowerCase()] || 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'public, max-age=3600',
    });
    fs.createReadStream(archivo).pipe(res);
  });
  return true;
}

// Añade utilidades a la respuesta.
function decorarRespuesta(res, opciones) {
  res.cookies = [];
  res.ponerCookie = (nombre, valor, { maxAge, httpOnly = true } = {}) => {
    let c = `${nombre}=${encodeURIComponent(valor)}; Path=/; SameSite=Lax`;
    if (httpOnly) c += '; HttpOnly';
    if (opciones.cookieSegura) c += '; Secure';
    if (maxAge !== undefined) c += `; Max-Age=${maxAge}`;
    res.cookies.push(c);
  };
  res.borrarCookie = (nombre) => res.ponerCookie(nombre, '', { maxAge: 0 });
  const cabecerasBase = () => {
    const h = {
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
    };
    if (res.cookies.length) h['Set-Cookie'] = res.cookies;
    return h;
  };
  res.html = (contenido, estado = 200) => {
    res.writeHead(estado, { ...cabecerasBase(), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(String(contenido));
  };
  res.json = (obj, estado = 200) => {
    res.writeHead(estado, { ...cabecerasBase(), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };
  res.redirigir = (destino) => {
    res.writeHead(303, { ...cabecerasBase(), Location: destino });
    res.end();
  };
  res.archivo = (contenido, tipo, nombre) => {
    res.writeHead(200, {
      ...cabecerasBase(),
      'Content-Type': tipo,
      'Content-Disposition': `attachment; filename="${nombre}"`,
      'Cache-Control': 'no-store',
    });
    res.end(contenido);
  };
}

module.exports = { Router, ErrorHttp, leerCookies, leerCuerpo, servirEstatico, decorarRespuesta, parsearMultipart };
