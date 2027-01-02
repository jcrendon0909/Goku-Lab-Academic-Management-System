import Counter from "../models/Counter.js";
import { maxNumericIdSuffix } from "./idSequence.js";

const prefijos = {
  alumno: "ALU",
  profesor: "PROF",
  grupo: "GRU",
  curso: "CUR",
  inscripcion: "INS",
  pago: "PAG",
  abono: "ABO",
  reagendacion: "REA",
  usuario: "USR",
  cursoVerano: "CV",
};

const fuentesIds = {
  alumno: { collection: "alumnos", field: "idAlumno" },
  profesor: { collection: "profesores", field: "idProfesor" },
  grupo: { collection: "grupos", field: "IdGrupo" },
  curso: { collection: "cursos", field: "idCurso" },
  abono: { collection: "abonos", field: "abonoId" },
  reagendacion: { collection: "reagendaciones", field: "ReagendacionId" },
  cursoVerano: { collection: "cursoveranos", field: "idCursoVerano" },
};

async function sincronizarSecuenciaConRegistros(tipo, prefijo) {
  const fuente = fuentesIds[tipo];
  if (!fuente) return;

  const documentos = await Counter.db
    .collection(fuente.collection)
    .find({ [fuente.field]: { $regex: `^${prefijo}\\d+$` } })
    .project({ [fuente.field]: 1, _id: 0 })
    .toArray();

  const maximoExistente = maxNumericIdSuffix(
    documentos.map((documento) => documento[fuente.field]),
    prefijo
  );

  // Nunca retroceder el contador: puede haber sido avanzado por otro proceso.
  await Counter.updateOne(
    { nombre: tipo },
    { $max: { secuencia: maximoExistente } },
    { upsert: true }
  );
}

export const generarId = async (tipo) => {
  const prefijo = prefijos[tipo];
  if (!prefijo) {
    throw new Error(`Tipo de ID desconocido: ${tipo}`);
  }

  // Importaciones o altas históricas pueden dejar el contador por debajo
  // del mayor identificador ya existente. Sincronizar antes de incrementarlo.
  await sincronizarSecuenciaConRegistros(tipo, prefijo);

  const counter = await Counter.findOneAndUpdate(
    { nombre: tipo },
    { $inc: { secuencia: 1 } },
    { new: true, upsert: true, returnDocument: "after" }
  );

  const numero = String(counter.secuencia).padStart(3, "0");
  return `${prefijo}${numero}`;
};
