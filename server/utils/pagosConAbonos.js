import Abono from "../models/Abono.js";

/** Devuelve todos los cargos tocados por movimientos, incluidos los anticipos distribuidos. */
export function extraerPagoIdsConAbonos(abonos) {
  const ids = new Set();
  for (const abono of Array.isArray(abonos) ? abonos : []) {
    if (abono?.pagoId) ids.add(String(abono.pagoId));
    for (const aplicacion of abono?.aplicaciones || []) {
      if (aplicacion?.pagoId) ids.add(String(aplicacion.pagoId));
    }
  }
  return [...ids];
}

export async function obtenerPagoIdsConAbonos({ idAlumno, grupoId }, session = null) {
  const filtro = { activo: { $ne: false } };
  if (idAlumno !== undefined) filtro.idAlumno = idAlumno;
  if (grupoId !== undefined) filtro.grupoId = grupoId;
  const query = Abono.find(filtro).select("pagoId aplicaciones");
  if (session) query.session(session);
  const abonos = await query.lean();
  return extraerPagoIdsConAbonos(abonos);
}
