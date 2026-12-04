'use strict';
// Agente de IA (OpenAI) que propone equipos. Solo recibe alias y valores de habilidades (RF-42).
const { config } = require('../config');

const INSTRUCCIONES = `Eres el agente de formación de equipos de GoodCrew, una plataforma educativa.
Recibes estudiantes identificados solo con alias (E01, E02, ...) y los valores de sus habilidades en escala de 25 a 100:
- duras_actual: autoevaluación del estudiante en esta actividad (puede faltar).
- duras_acumulado: calificación acumulada con este docente en actividades anteriores (puede faltar).
- blandas: calificación vigente de habilidades blandas (cuestionario inicial y coevaluaciones con este docente).
- historial: resultados en actividades cerradas anteriores del mismo docente.
Reglas obligatorias:
1. Forma exactamente tantos equipos como elementos tenga "tamanos_equipos", con esos tamaños.
2. Cada alias aparece en un solo equipo y todos los alias deben quedar asignados.
3. Procura habilidades complementarias: que cada equipo cubra las habilidades requeridas y que las habilidades de mayor nivel no se concentren en un mismo equipo.
4. Si a un estudiante le faltan datos, usa los que tenga; si no tiene ninguno, asígnalo donde equilibre mejor.
Responde únicamente con JSON con esta forma:
{"equipos":[{"numero":1,"integrantes":["E01","E05"],"justificacion":"frase breve"}]}`;

async function proponerEquipos(datos) {
  if (!config.openaiKey) throw new Error('No hay llave de OpenAI configurada (OPENAI_API_KEY).');
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), config.openaiTimeoutMs);
  try {
    const r = await fetch(`${config.openaiUrl}/chat/completions`, {
      method: 'POST',
      signal: control.signal,
      headers: { Authorization: `Bearer ${config.openaiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.openaiModelo,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: INSTRUCCIONES },
          { role: 'user', content: `<<DATOS>>${JSON.stringify(datos)}<</DATOS>>` },
        ],
      }),
    });
    if (!r.ok) {
      const cuerpo = await r.text().catch(() => '');
      throw new Error(r.status === 429 ? 'El agente alcanzó su límite de uso.' : `El agente respondió con error ${r.status}. ${cuerpo.slice(0, 200)}`);
    }
    const json = await r.json();
    const contenido = json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
    const propuesta = JSON.parse(contenido || '{}');
    if (!Array.isArray(propuesta.equipos)) throw new Error('El agente entregó una respuesta sin equipos.');
    return propuesta.equipos.map((e) => ({
      integrantes: Array.isArray(e.integrantes) ? e.integrantes.map(String) : [],
      justificacion: typeof e.justificacion === 'string' ? e.justificacion.slice(0, 300) : '',
    }));
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('El agente no respondió a tiempo.');
    throw e;
  } finally {
    clearTimeout(reloj);
  }
}

module.exports = { proponerEquipos, INSTRUCCIONES };
