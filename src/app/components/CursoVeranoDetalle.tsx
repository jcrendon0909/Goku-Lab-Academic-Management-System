import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiFetch } from '../../services/api';
import { toast } from 'sonner';
import { ArrowLeft, User, Trash2, Plus, Calendar, Clock, Users, UserPlus } from 'lucide-react';
import { AsignacionProfesorVeranoForm } from './AsignacionProfesorVeranoForm';
import { InscripcionVeranoForm } from './InscripcionVeranoForm';
import { formatearFechaDisplay, fechaHoyMexico } from '../../utils/fechas';
import { SortableTableHead } from './ui/SortableTableHead';
import { nextSortState, sortRows, type SortState } from '../utils/tableSorting';

interface Asignacion {
  _id: string;
  idProfesor: string;
  nombreProfesor: string;
  dias: number[];
  horasPorDia: number;
  semanas: number;
}

interface Curso {
  idCursoVerano: string;
  nombre: string;
  modalidad: string;
  año: number;
  fechaInicio: string;
  fechaFin: string;
  estatus: string;
}

interface PagoExperience {
  _id: string;
  montoPago: number;
  fechaPago: string;
  metodoPago?: string;
  referencia?: string;
  notas?: string;
  activo?: boolean;
  motivoEliminacion?: string;
}

interface Inscripcion {
  _id: string;
  idAlumno: string;
  nombreAlumno: string;
  montoPago: number;
  totalPagado?: number;
  montoTotal?: number;
  saldoPendiente?: number | null;
  usaHistorialPagos?: boolean;
  historialPagosIncompleto?: boolean;
  pagos?: PagoExperience[];
  fechaPago?: string;
  createdAt?: string;
  semanasPagadas: number;
  fechaInicio: string;
  fechaFin: string;
  notas: string;
}

const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export function CursoVeranoDetalle() {
  const { id } = useParams<{ id: string }>();
  const [curso, setCurso] = useState<Curso | null>(null);
  const [asignaciones, setAsignaciones] = useState<Asignacion[]>([]);
  const [inscripciones, setInscripciones] = useState<Inscripcion[]>([]);
  const [sortState, setSortState] = useState<SortState | null>({ key: 'nombreAlumno', direction: 'asc' });
  const [sortPagosExperience, setSortPagosExperience] = useState<SortState | null>({ key: 'fechaPago', direction: 'desc' });
  const inscripcionesOrdenadas = useMemo(() => sortRows(inscripciones, sortState), [inscripciones, sortState]);
  const [profesores, setProfesores] = useState<any[]>([]);
  const [cargando, setCargando] = useState(true);
  const [mostrarFormAsignacion, setMostrarFormAsignacion] = useState(false);
  const [mostrarFormInscripcion, setMostrarFormInscripcion] = useState(false);
  const [asignacionEditando, setAsignacionEditando] = useState<Asignacion | null>(null);
  const [mostrarPagosId, setMostrarPagosId] = useState<string | null>(null);
  const [pagoMonto, setPagoMonto] = useState('');
  const [pagoFecha, setPagoFecha] = useState(fechaHoyMexico());
  const [pagoMetodo, setPagoMetodo] = useState('Efectivo');
  const [pagoReferencia, setPagoReferencia] = useState('');
  const [pagoNotas, setPagoNotas] = useState('');
  const [guardandoPago, setGuardandoPago] = useState(false);
  const clavesPagoExperienceRef = useRef(new Map<string, string>());

  // Estados para edición inline de inscripciones
  const [inscripcionEditando, setInscripcionEditando] = useState<string | null>(null);
  const [formularioInscripcion, setFormularioInscripcion] = useState({
    nombreAlumno: '',
    montoPago: 0,
    montoTotal: '',
    fechaPago: '',
    semanasPagadas: 0,
    fechaInicio: '',
    fechaFin: '',
    notas: ''
  });

  const cargarDatos = async () => {
    if (!id) return;
    try {
      setCargando(true);
      const [resCurso, resAsignaciones, resInscripciones, resProfesores] = await Promise.all([
        apiFetch(`/cursos-verano/${id}`),
        apiFetch(`/cursos-verano/${id}/asignaciones`),
        apiFetch(`/cursos-verano/${id}/inscripciones`),
        apiFetch('/profesores')
      ]);

      if (!resCurso.ok) throw new Error('Error al cargar curso');
      if (!resAsignaciones.ok) throw new Error('Error al cargar asignaciones');
      if (!resInscripciones.ok) throw new Error('Error al cargar inscripciones');
      if (!resProfesores.ok) throw new Error('Error al cargar profesores');

      const cursoData = await resCurso.json();
      const asignacionesData = await resAsignaciones.json();
      const inscripcionesData = await resInscripciones.json();
      const profesoresData = await resProfesores.json();

      setCurso(cursoData);
      setAsignaciones(asignacionesData);
      setInscripciones(inscripcionesData);
      setProfesores(profesoresData.filter((p: any) => p.estatus === 'Activo' || p.estatus === 'activo'));
    } catch (error) {
      toast.error('Error al cargar datos');
      console.error(error);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    cargarDatos();
  }, [id]);

  const eliminarAsignacion = async (asignacionId: string) => {
    if (!confirm('¿Eliminar esta asignación?')) return;
    try {
      const res = await apiFetch(`/cursos-verano/asignaciones/${asignacionId}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Error al eliminar');
      toast.success('Asignación eliminada');
      cargarDatos();
    } catch (error) {
      toast.error('Error al eliminar');
      console.error(error);
    }
  };

  const eliminarInscripcion = async (inscripcionId: string) => {
    if (!confirm('¿Eliminar esta inscripción?')) return;
    try {
      const res = await apiFetch(`/cursos-verano/inscripciones/${inscripcionId}`, {
        method: 'DELETE'
      });
      if (!res.ok) throw new Error('Error al eliminar');
      toast.success('Inscripción eliminada');
      cargarDatos();
    } catch (error) {
      toast.error('Error al eliminar');
      console.error(error);
    }
  };

  // === Funciones para edición inline de inscripciones ===
  const iniciarEdicionInscripcion = (inscripcion: Inscripcion) => {
    setInscripcionEditando(inscripcion._id);
    setFormularioInscripcion({
      nombreAlumno: inscripcion.nombreAlumno || '',
      montoPago: inscripcion.montoPago || 0,
      montoTotal: inscripcion.montoTotal !== undefined ? String(inscripcion.montoTotal) : '',
      fechaPago: inscripcion.fechaPago ? String(inscripcion.fechaPago).slice(0, 10) : (inscripcion.createdAt ? String(inscripcion.createdAt).slice(0, 10) : ''),
      semanasPagadas: inscripcion.semanasPagadas || 0,
      fechaInicio: inscripcion.fechaInicio ? String(inscripcion.fechaInicio).slice(0, 10) : '',
      fechaFin: inscripcion.fechaFin ? String(inscripcion.fechaFin).slice(0, 10) : '',
      notas: inscripcion.notas || ''
    });
  };

  const guardarInscripcion = async () => {
    try {
      const inscripcionActual = inscripciones.find((item) => item._id === inscripcionEditando);
      const payload: any = { ...formularioInscripcion };
      if (inscripcionActual?.usaHistorialPagos) {
        delete payload.montoPago;
        delete payload.fechaPago;
      }
      const res = await apiFetch(`/cursos-verano/inscripciones/${inscripcionEditando}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('Error al actualizar');
      toast.success('Inscripción actualizada');
      setInscripcionEditando(null);
      cargarDatos();
    } catch (error) {
      toast.error('Error al guardar cambios');
      console.error(error);
    }
  };

  const registrarPagoExperience = async (ins: Inscripcion) => {
    const monto = Number(pagoMonto);
    if (!Number.isFinite(monto) || monto <= 0 || !pagoFecha) {
      toast.error('Captura un importe y una fecha de cobro válidos');
      return;
    }
    if ((!ins.usaHistorialPagos || ins.historialPagosIncompleto) && !confirm(
      'Esta inscripción conserva un importe histórico, pero no tiene movimientos de pago asociados. Al continuar, el importe histórico dejará de contabilizarse y será sustituido por los pagos reales que registres. Confirma solo si vas a reconstruir el historial de cobros. ¿Deseas continuar?'
    )) return;

    const payload = {
      montoPago: monto,
      fechaPago: pagoFecha,
      metodoPago: String(pagoMetodo || 'Efectivo').trim(),
      referencia: pagoReferencia.trim(),
      notas: pagoNotas.trim(),
      reemplazarHistorico: !ins.usaHistorialPagos || ins.historialPagosIncompleto,
    };
    const huellaCliente = JSON.stringify({ inscripcionId: ins._id, ...payload });
    let idempotencyKey = clavesPagoExperienceRef.current.get(huellaCliente);
    if (!idempotencyKey) {
      idempotencyKey = `experience-${crypto.randomUUID()}`;
      clavesPagoExperienceRef.current.set(huellaCliente, idempotencyKey);
    }

    setGuardandoPago(true);
    try {
      const enviarPago = async (confirmarDuplicado: boolean) => {
        const response = await apiFetch(`/cursos-verano/inscripciones/${ins._id}/pagos`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify({
            ...payload,
            confirmarPosibleDuplicado: confirmarDuplicado,
          }),
        });
        const data = await response.json().catch(() => ({}));
        return { response, data };
      };

      let resultado = await enviarPago(false);
      if (resultado.response.status === 409 && resultado.data.code === 'POSSIBLE_DUPLICATE') {
        const similar = resultado.data.possibleDuplicate || {};
        const fechaSimilar = similar.fechaPago ? new Date(similar.fechaPago).toLocaleDateString('es-MX') : 'fecha no disponible';
        const confirmar = confirm(
          `Se encontró un pago muy similar de $${Number(similar.montoPago || 0).toLocaleString('es-MX')} del ${fechaSimilar} (${similar.metodoPago || 'método no indicado'}). ¿Confirmas que se trata de un segundo cobro real?`
        );
        if (!confirmar) return;
        resultado = await enviarPago(true);
      }

      if (!resultado.response.ok) {
        throw new Error(resultado.data.error || 'No se pudo registrar el pago');
      }

      clavesPagoExperienceRef.current.delete(huellaCliente);
      toast.success(resultado.data.replayed ? 'El pago ya estaba registrado; se recuperó el movimiento existente' : 'Pago registrado con su fecha efectiva');
      setPagoMonto('');
      setPagoReferencia('');
      setPagoNotas('');
      await cargarDatos();
    } catch (error: any) {
      toast.error(error.message || 'Error al registrar pago');
    } finally {
      setGuardandoPago(false);
    }
  };

  const editarPagoExperience = async (ins: Inscripcion, pago: PagoExperience) => {
    const montoTexto = prompt('Nuevo importe del pago:', String(pago.montoPago));
    if (montoTexto === null) return;
    const fecha = prompt('Fecha efectiva (AAAA-MM-DD):', String(pago.fechaPago).slice(0, 10));
    if (fecha === null) return;
    const monto = Number(montoTexto);
    if (!Number.isFinite(monto) || monto <= 0 || !/^\\d{4}-\\d{2}-\\d{2}$/.test(fecha)) {
      toast.error('Importe o fecha inválidos');
      return;
    }
    try {
      const res = await apiFetch(`/cursos-verano/inscripciones/${ins._id}/pagos/${pago._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ montoPago: monto, fechaPago: fecha }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo editar el pago');
      toast.success('Pago actualizado');
      cargarDatos();
    } catch (error: any) {
      toast.error(error.message || 'Error al editar pago');
    }
  };

  const anularPagoExperience = async (ins: Inscripcion, pago: PagoExperience) => {
    if (!confirm('¿Anular este movimiento? Se conservará en el historial de auditoría y dejará de sumar en los reportes.')) return;
    try {
      const res = await apiFetch(`/cursos-verano/inscripciones/${ins._id}/pagos/${pago._id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ motivo: 'Anulado desde el detalle de Experiences' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo anular el pago');
      toast.success('Movimiento anulado');
      cargarDatos();
    } catch (error: any) {
      toast.error(error.message || 'Error al anular pago');
    }
  };

  const formatFechaLocal = (fecha: string) => {
    if (!fecha) return '';
    const date = new Date(fecha);
    return date.toLocaleDateString('es-MX', { timeZone: 'UTC' });
  };

  // Función para obtener el nombre del profesor a partir del ID
  const obtenerNombreProfesor = (id: string) => {
    if (!id) return 'Sin nombre';
    const prof = profesores.find(p => p.idProfesor === id);
    return prof ? prof.nombre : id;
  };

  if (cargando) {
    return <div className="p-8 text-center text-gray-500">⏳ Cargando...</div>;
  }

  if (!curso) {
    return <div className="p-8 text-center text-gray-500">Curso no encontrado</div>;
  }

  return (
    <div className="min-h-full bg-gradient-to-br from-yellow-50 via-orange-50 to-amber-50 p-4 md:p-6">
      <div className="w-full max-w-5xl mx-auto">
        <Link
          to="/cursos-verano"
          className="inline-flex items-center gap-2 text-yellow-700 hover:text-yellow-900 transition-colors mb-4 group"
        >
          <ArrowLeft className="h-5 w-5 group-hover:-translate-x-1 transition-transform" />
          <span>Volver a la lista</span>
        </Link>

        <div className="bg-white/90 backdrop-blur-sm rounded-3xl shadow-2xl border-2 border-yellow-200 p-6 max-h-[calc(100vh-150px)] overflow-y-auto">
          {/* Cabecera del curso */}
          <div className="flex items-start justify-between mb-6">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">{curso.nombre}</h1>
              <p className="text-sm text-gray-600">
                {curso.modalidad === 'verano' ? '☀️ Verano' : curso.modalidad === 'especial' ? '✨ Especial' : '🌊 Pre-verano'} - {curso.año}
              </p>
              <p className="text-sm text-gray-600">
                📅 {formatearFechaDisplay(curso.fechaInicio)} - {formatearFechaDisplay(curso.fechaFin)}
              </p>
              <span className={`inline-block mt-2 px-3 py-1 rounded-full text-xs font-bold ${
                curso.estatus === 'activo' ? 'bg-green-100 text-green-700' :
                curso.estatus === 'finalizado' ? 'bg-blue-100 text-blue-700' :
                'bg-red-100 text-red-700'
              }`}>
                {curso.estatus === 'activo' ? '✅ Activo' :
                 curso.estatus === 'finalizado' ? '📌 Finalizado' : '⛔ Cancelado'}
              </span>
            </div>
            <button
              onClick={() => {
                setAsignacionEditando(null);
                setMostrarFormAsignacion(true);
              }}
              className="px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition font-medium flex items-center gap-2"
            >
              <Plus className="h-4 w-4" />
              Asignar profesor
            </button>
          </div>

          {/* Profesores asignados */}
          <h2 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
            <User className="h-5 w-5 text-blue-600" />
            Profesores asignados ({asignaciones.length})
          </h2>

          {asignaciones.length === 0 ? (
            <p className="text-sm text-gray-500 bg-gray-50 p-4 rounded-xl border-2 border-dashed border-gray-200 text-center">
              😅 No hay profesores asignados aún.
            </p>
          ) : (
            <div className="space-y-3 mb-8">
              {asignaciones.map((asig) => (
                <div key={asig._id} className="bg-white border-2 border-blue-100 rounded-xl p-4 hover:border-blue-300 transition">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-bold text-gray-900">
                        {asig.nombreProfesor || obtenerNombreProfesor(asig.idProfesor) || 'Sin nombre'}
                      </p>
                      <div className="flex flex-wrap gap-2 mt-1">
                        <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {asig.dias.map(d => DIAS_SEMANA[d]).join(', ')}
                        </span>
                        <span className="text-xs bg-green-50 text-green-700 px-2 py-0.5 rounded-full flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {asig.horasPorDia}h/día
                        </span>
                        <span className="text-xs bg-purple-50 text-purple-700 px-2 py-0.5 rounded-full flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          Horario operativo
                        </span>
                        <span className="text-xs bg-yellow-50 text-yellow-700 px-2 py-0.5 rounded-full">
                          {asig.semanas} semanas
                        </span>
                        <span className="text-xs bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full">
                          Total: {asig.dias.length * asig.horasPorDia * asig.semanas}h
                        </span>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => {
                          setAsignacionEditando(asig);
                          setMostrarFormAsignacion(true);
                        }}
                        className="text-blue-600 hover:text-blue-800 text-sm font-medium"
                      >
                        Editar
                      </button>
                      <button
                        onClick={() => eliminarAsignacion(asig._id)}
                        className="text-red-600 hover:text-red-800 transition"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Alumnos inscritos con edición inline */}
          <div className="mt-8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <Users className="h-5 w-5 text-green-600" />
                Alumnos inscritos ({inscripciones.length})
              </h2>
              <button
                onClick={() => setMostrarFormInscripcion(true)}
                className="px-4 py-2 bg-green-600 text-white rounded-xl hover:bg-green-700 transition font-medium flex items-center gap-2"
              >
                <UserPlus className="h-4 w-4" />
                Inscribir alumno
              </button>
            </div>

            {inscripciones.length === 0 ? (
              <p className="text-sm text-gray-500 bg-gray-50 p-4 rounded-xl border-2 border-dashed border-gray-200 text-center">
                😅 No hay alumnos inscritos aún.
              </p>
            ) : (
              <div className="gl-table-scroll ">
                <table className="gl-data-table w-full divide-y divide-gray-200">
                  <thead className="bg-gray-50">
                    <tr>
                      <SortableTableHead label="Alumno" sortKey="nombreAlumno" sortState={sortState} onSort={(key) => setSortState((current) => nextSortState(current, key))} className="px-4 py-2 text-left text-xs font-bold text-gray-700 uppercase" />
                      <SortableTableHead label="Monto" sortKey="montoPago" sortState={sortState} onSort={(key) => setSortState((current) => nextSortState(current, key))} className="px-4 py-2 text-right text-xs font-bold text-gray-700 uppercase" align="right" />
                      <SortableTableHead label="Fecha de cobro" sortKey="fechaPago" sortState={sortState} onSort={(key) => setSortState((current) => nextSortState(current, key))} className="px-4 py-2 text-left text-xs font-bold text-gray-700 uppercase" />
                      <SortableTableHead label="Semanas" sortKey="semanasPagadas" sortState={sortState} onSort={(key) => setSortState((current) => nextSortState(current, key))} className="px-4 py-2 text-left text-xs font-bold text-gray-700 uppercase" />
                      <SortableTableHead label="Inicio" sortKey="fechaInicio" sortState={sortState} onSort={(key) => setSortState((current) => nextSortState(current, key))} className="px-4 py-2 text-left text-xs font-bold text-gray-700 uppercase" />
                      <SortableTableHead label="Fin" sortKey="fechaFin" sortState={sortState} onSort={(key) => setSortState((current) => nextSortState(current, key))} className="px-4 py-2 text-left text-xs font-bold text-gray-700 uppercase" />
                      <th className="px-4 py-2 text-right text-xs font-bold text-gray-700 uppercase">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white divide-y divide-gray-200">
                    {inscripcionesOrdenadas.map((ins) => {
                      const esEditando = inscripcionEditando === ins._id;
                      return (
                        <React.Fragment key={ins._id}><tr className="hover:bg-gray-50">
                          <td className="px-4 py-2 text-sm">
                            {esEditando ? (
                              <input
                                type="text"
                                value={formularioInscripcion.nombreAlumno}
                                onChange={(e) => setFormularioInscripcion({...formularioInscripcion, nombreAlumno: e.target.value})}
                                className="border rounded px-2 py-1 w-full text-sm"
                              />
                            ) : (
                              <span className="font-medium text-gray-900">{ins.nombreAlumno}</span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-sm">
                            {esEditando ? (
                              <>
                                <input
                                  type="number"
                                  value={formularioInscripcion.montoPago}
                                  onChange={(e) => setFormularioInscripcion({...formularioInscripcion, montoPago: Number(e.target.value)})}
                                  className="border rounded px-2 py-1 w-24 text-sm"
                                  disabled={ins.usaHistorialPagos}
                                  title={ins.usaHistorialPagos ? "Edita los importes desde Historial de pagos" : ""}
                                />
                                <input
                                type="number"
                                min="0"
                                step="0.01"
                                placeholder="Total acordado (opcional)"
                                value={formularioInscripcion.montoTotal}
                                onChange={(e) => setFormularioInscripcion({...formularioInscripcion, montoTotal: e.target.value})}
                                className="mt-1 border rounded px-2 py-1 w-32 text-xs"
                                />
                              </>
                            ) : (
                              <>
                                <span className="text-gray-700 font-semibold">${Number(ins.totalPagado ?? ins.montoPago).toFixed(2)}</span>
                                {ins.montoTotal !== undefined && <span className="block text-xs text-gray-500">Saldo: ${Number(ins.saldoPendiente || 0).toFixed(2)}</span>}
                              </>
                            )}
                          </td>
                          <td className="px-4 py-2 text-sm">
                            {esEditando ? (
                              <input type="date" value={formularioInscripcion.fechaPago} onChange={(e) => setFormularioInscripcion({...formularioInscripcion, fechaPago: e.target.value})} className="border rounded px-2 py-1 text-sm" disabled={ins.usaHistorialPagos} title={ins.usaHistorialPagos ? "Edita las fechas desde Historial de pagos" : ""} />
                            ) : (
                              <span className="text-gray-600">{ins.usaHistorialPagos ? 'Ver historial de pagos' : formatFechaLocal(ins.fechaPago || ins.createdAt || '')}</span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-sm">
                            {esEditando ? (
                              <input
                                type="number"
                                value={formularioInscripcion.semanasPagadas}
                                onChange={(e) => setFormularioInscripcion({...formularioInscripcion, semanasPagadas: Number(e.target.value)})}
                                className="border rounded px-2 py-1 w-16 text-sm"
                              />
                            ) : (
                              <span className="text-gray-600">{ins.semanasPagadas}</span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-sm">
                            {esEditando ? (
                              <input
                                type="date"
                                value={formularioInscripcion.fechaInicio}
                                onChange={(e) => setFormularioInscripcion({...formularioInscripcion, fechaInicio: e.target.value})}
                                className="border rounded px-2 py-1 text-sm"
                              />
                            ) : (
                              <span className="text-gray-600">{formatFechaLocal(ins.fechaInicio)}</span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-sm">
                            {esEditando ? (
                              <input
                                type="date"
                                value={formularioInscripcion.fechaFin}
                                onChange={(e) => setFormularioInscripcion({...formularioInscripcion, fechaFin: e.target.value})}
                                className="border rounded px-2 py-1 text-sm"
                              />
                            ) : (
                              <span className="text-gray-600">{formatFechaLocal(ins.fechaFin)}</span>
                            )}
                          </td>
                          <td className="px-4 py-2 text-right text-sm space-x-2">
                            {esEditando ? (
                              <>
                                <button
                                  onClick={guardarInscripcion}
                                  className="text-green-600 hover:text-green-800 font-medium"
                                >
                                  💾 Guardar
                                </button>
                                <button
                                  onClick={() => setInscripcionEditando(null)}
                                  className="text-gray-500 hover:text-gray-700"
                                >
                                  ✖ Cancelar
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  onClick={() => iniciarEdicionInscripcion(ins)}
                                  className="text-blue-600 hover:text-blue-800 font-medium mr-2"
                                >
                                  ✏️ Editar
                                </button>
                                <button
                                  onClick={() => setMostrarPagosId(mostrarPagosId === ins._id ? null : ins._id)}
                                  className="text-amber-700 hover:text-amber-900 font-medium mr-2"
                                >
                                  💳 Pagos
                                </button>
                                <button
                                  onClick={() => eliminarInscripcion(ins._id)}
                                  disabled={ins.usaHistorialPagos || (ins.pagos?.length || 0) > 0}
                                  title={ins.usaHistorialPagos || (ins.pagos?.length || 0) > 0 ? "No se puede eliminar una inscripción con historial de pagos" : "Eliminar inscripción"}
                                  className="text-red-600 hover:text-red-800 transition disabled:opacity-30 disabled:cursor-not-allowed"
                                >
                                  <Trash2 className="h-4 w-4 inline" />
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                        {mostrarPagosId === ins._id && (
                          <tr className="bg-amber-50/70">
                            <td colSpan={7} className="px-4 py-4">
                              <div className="space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="font-semibold text-gray-800">Historial de pagos</p>
                                    <p className="text-xs text-gray-600">
                                      Total cobrado: ${Number(ins.totalPagado ?? ins.montoPago).toFixed(2)}
                                      {ins.montoTotal !== undefined ? ` · Saldo: ${Number(ins.saldoPendiente || 0).toFixed(2)}` : ' · Total acordado no definido'}
                                    </p>
                                    {ins.historialPagosIncompleto && (
                                      <p className="mt-2 text-xs font-medium text-amber-800">
                                        No se localizaron movimientos en el libro de pagos. Se conserva el importe histórico; confirma los comprobantes antes de sustituirlo por nuevos movimientos.
                                      </p>
                                    )}
                                  </div>
                                  <span className="text-xs text-gray-500">{ins.pagos?.filter((pago) => pago.activo !== false).length || 0} movimiento(s) activo(s)</span>
                                </div>
                                {ins.pagos && ins.pagos.length > 0 ? (
                                  <div className="gl-table-scroll ">
                                    <table className="gl-data-table w-full text-sm">
                                      <thead><tr className="text-left text-xs text-gray-500">
                                        <SortableTableHead label="Fecha efectiva" sortKey="fechaPago" sortState={sortPagosExperience} onSort={(key) => setSortPagosExperience((current) => nextSortState(current, key))} className="py-1" />
                                        <SortableTableHead label="Importe" sortKey="montoPago" sortState={sortPagosExperience} onSort={(key) => setSortPagosExperience((current) => nextSortState(current, key))} className="py-1 text-right" align="right" />
                                        <SortableTableHead label="Método" sortKey="metodoPago" sortState={sortPagosExperience} onSort={(key) => setSortPagosExperience((current) => nextSortState(current, key))} className="py-1" />
                                        <SortableTableHead label="Referencia / notas" sortKey="referencia" sortState={sortPagosExperience} onSort={(key) => setSortPagosExperience((current) => nextSortState(current, key))} className="py-1" />
                                        <th>Acciones</th>
                                      </tr></thead>
                                      <tbody>
                                        {sortRows(ins.pagos || [], sortPagosExperience, (pago, key) => key === 'referencia' ? `${pago.referencia || ''} ${pago.notas || ''}` : (pago as any)[key]).map((pago) => (
                                          <tr key={pago._id} className={`border-t border-amber-200 ${pago.activo === false ? "opacity-60" : ""}`}>
                                            <td className="py-2">{formatFechaLocal(pago.fechaPago)}</td>
                                            <td className="font-semibold">${Number(pago.montoPago).toFixed(2)}{pago.activo === false && <span className="ml-2 text-xs text-red-700">Anulado</span>}</td>
                                            <td>{pago.metodoPago || 'Efectivo'}</td>
                                            <td>{[pago.referencia, pago.notas].filter(Boolean).join(' · ') || '—'}</td>
                                            <td className="space-x-2 whitespace-nowrap">
                                              {pago.activo !== false ? (
                                                <>
                                                  <button onClick={() => editarPagoExperience(ins, pago)} className="text-blue-700 hover:underline">Editar</button>
                                                  <button onClick={() => anularPagoExperience(ins, pago)} className="text-red-700 hover:underline">Anular</button>
                                                </>
                                              ) : (
                                                <span className="text-xs text-gray-500">{pago.motivoEliminacion || 'Movimiento anulado'}</span>
                                              )}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : (
                                  <p className="text-sm text-amber-800">No hay movimientos separados. El importe histórico se conserva hasta que registres los cobros reales.</p>
                                )}
                                <div className="grid grid-cols-1 md:grid-cols-5 gap-2 items-end border-t border-amber-200 pt-3">
                                  <label className="text-xs text-gray-600">Importe
                                    <input type="number" min="0.01" step="0.01" value={pagoMonto} onChange={(e) => setPagoMonto(e.target.value)} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm" placeholder="0.00" />
                                  </label>
                                  <label className="text-xs text-gray-600">Fecha de cobro
                                    <input type="date" value={pagoFecha} onChange={(e) => setPagoFecha(e.target.value)} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm" />
                                  </label>
                                  <label className="text-xs text-gray-600">Método
                                    <select value={pagoMetodo} onChange={(e) => setPagoMetodo(e.target.value)} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm">
                                      <option>Efectivo</option><option>Transferencia</option><option>Tarjeta</option><option>Depósito</option><option>Otro</option>
                                    </select>
                                  </label>
                                  <label className="text-xs text-gray-600">Referencia
                                    <input value={pagoReferencia} onChange={(e) => setPagoReferencia(e.target.value)} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm" placeholder="Opcional" />
                                  </label>
                                  <button disabled={guardandoPago} onClick={() => registrarPagoExperience(ins)} className="rounded-lg bg-green-600 px-3 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50">
                                    {guardandoPago ? 'Guardando…' : ins.usaHistorialPagos ? 'Agregar abono' : 'Convertir y registrar'}
                                  </button>
                                </div>
                                <label className="block text-xs text-gray-600">Notas del movimiento
                                  <input value={pagoNotas} onChange={(e) => setPagoNotas(e.target.value)} className="mt-1 w-full rounded-lg border px-2 py-2 text-sm" placeholder="Opcional" />
                                </label>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Formulario de asignación de profesor */}
          {mostrarFormAsignacion && (
            <div className="mt-6">
              <AsignacionProfesorVeranoForm
                cursoId={id!}
                onSuccess={() => {
                  setMostrarFormAsignacion(false);
                  setAsignacionEditando(null);
                  cargarDatos();
                }}
                onCancel={() => {
                  setMostrarFormAsignacion(false);
                  setAsignacionEditando(null);
                }}
                asignacionExistente={asignacionEditando || undefined}
              />
            </div>
          )}

          {/* Formulario de inscripción de alumno */}
          {mostrarFormInscripcion && (
            <div className="mt-6">
              <InscripcionVeranoForm
                cursoId={id!}
                cursoFechaInicio={curso.fechaInicio}
                cursoFechaFin={curso.fechaFin}
                onSuccess={() => {
                  setMostrarFormInscripcion(false);
                  cargarDatos();
                }}
                onCancel={() => setMostrarFormInscripcion(false)}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}