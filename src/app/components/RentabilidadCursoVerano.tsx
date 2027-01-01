import React, { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiFetch } from '../../services/api';
import { toast } from 'sonner';
import BackgroundVideo from './BackgroundVideo';
import { ArrowLeft, Users, User } from 'lucide-react';
import { formatearFechaDisplay } from '../../utils/fechas';
import { SortableTableHead } from './ui/SortableTableHead';
import { nextSortState, sortRows, type SortState } from '../utils/tableSorting';

interface RentabilidadData {
  idCursoVerano: string;
  nombre: string;
  ingresos: number;
  costos: null;
  utilidad: null;
  alumnosInscritos: number;
  profesoresAsignados: number;
  detalle: {
    inscripciones: Array<{
      id: string;
      alumno: string;
      monto: number;
      semanas: number;
      fechaInicio: string;
      fechaFin: string;
    }>;
    asignaciones: Array<{
      profesor: string;
      dias: number[];
      horasPorDia: number;
      semanas: number;
      horasProgramadas: number;
    }>;
  };
}

export function RentabilidadCursoVerano() {
  const { id } = useParams<{ id: string }>();
  const [cargando, setCargando] = useState(true);
  const [data, setData] = useState<RentabilidadData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sortInscripciones, setSortInscripciones] = useState<SortState | null>({ key: 'alumno', direction: 'asc' });
  const [sortAsignaciones, setSortAsignaciones] = useState<SortState | null>({ key: 'profesor', direction: 'asc' });
  const inscripcionesOrdenadas = useMemo(() => sortRows(data?.detalle.inscripciones || [], sortInscripciones), [data, sortInscripciones]);
  const asignacionesOrdenadas = useMemo(() => sortRows(data?.detalle.asignaciones || [], sortAsignaciones), [data, sortAsignaciones]);

  useEffect(() => {
    const cargarDatos = async () => {
      if (!id) return;
      try {
        setCargando(true);
        setError(null);
        const res = await apiFetch(`/cursos-verano/${id}/rentabilidad`);
        if (!res.ok) {
          const errorData = await res.json();
          throw new Error(errorData.error || 'Error al cargar rentabilidad');
        }
        const json = await res.json();
        setData(json);
      } catch (err: any) {
        setError(err.message || 'Error al cargar los datos');
        toast.error('Error al cargar rentabilidad');
      } finally {
        setCargando(false);
      }
    };
    cargarDatos();
  }, [id]);

  const formatearMoneda = (monto: number) => {
    return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(monto || 0);
  };

  const decorativeVideos: { src: string; position: any }[] = [];

  if (cargando) {
    return (
      <div className="p-8 text-center text-gray-500">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-yellow-500 mx-auto"></div>
        <p className="mt-4">Cargando rentabilidad...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 text-center text-red-500">
        <p>❌ {error}</p>
        <Link to={`/cursos-verano/${id}`} className="mt-4 inline-block text-blue-500 hover:underline">
          Volver al curso
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-8 text-center text-gray-500">
        <p>No se encontraron datos de rentabilidad</p>
      </div>
    );
  }

  const ingresos = data.ingresos || 0;
  const alumnosInscritos = data.alumnosInscritos || 0;
  const profesoresAsignados = data.profesoresAsignados || 0;

  return (
    <BackgroundVideo
      videoSrc="https://media.gokulab.mx/Galery/videos/codyanimado.mp4"
      decorativeVideos={decorativeVideos}
    >
      <div className="p-4 md:p-6 w-full max-w-7xl mx-auto">
        <Link
          to={`/cursos-verano/${id}`}
          className="inline-flex items-center gap-2 text-white hover:text-yellow-300 transition-colors mb-4 group"
        >
          <ArrowLeft className="h-5 w-5 group-hover:-translate-x-1 transition-transform" />
          <span>Volver al curso</span>
        </Link>

        <div className="bg-white/80 backdrop-blur-md rounded-3xl shadow-2xl border-2 border-yellow-200 p-6">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Resumen del programa</h1>
          <p className="text-gray-600 mb-6">{data.nombre}</p>

          <div className="bg-green-50 rounded-xl p-4 border border-green-200 mb-6">
            <p className="text-sm text-gray-600">Ingresos registrados del programa</p>
            <p className="text-2xl font-bold text-green-700">{formatearMoneda(ingresos)}</p>
            <p className="text-xs text-gray-600 mt-2">La nómina no se estima aquí. Registra los pagos efectivos en Nómina Profesores; se reflejan en los reportes financieros y de rentabilidad por profesor.</p>
          </div>

          {/* Detalle de alumnos */}
          <div className="mb-6">
            <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2 mb-3">
              <Users className="h-5 w-5 text-green-600" />
              Alumnos inscritos ({alumnosInscritos})
            </h2>
            {data.detalle.inscripciones.length === 0 ? (
              <p className="text-gray-500">No hay alumnos inscritos.</p>
            ) : (
              <div className="gl-table-scroll ">
                <table className="gl-data-table w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <SortableTableHead label="Alumno" sortKey="alumno" sortState={sortInscripciones} onSort={(key) => setSortInscripciones((current) => nextSortState(current, key))} className="px-4 py-2 text-left" />
                      <SortableTableHead label="Monto" sortKey="monto" sortState={sortInscripciones} onSort={(key) => setSortInscripciones((current) => nextSortState(current, key))} className="px-4 py-2 text-right" align="right" />
                      <SortableTableHead label="Semanas" sortKey="semanas" sortState={sortInscripciones} onSort={(key) => setSortInscripciones((current) => nextSortState(current, key))} className="px-4 py-2 text-left" />
                      <SortableTableHead label="Inicio" sortKey="fechaInicio" sortState={sortInscripciones} onSort={(key) => setSortInscripciones((current) => nextSortState(current, key))} className="px-4 py-2 text-left" />
                      <SortableTableHead label="Fin" sortKey="fechaFin" sortState={sortInscripciones} onSort={(key) => setSortInscripciones((current) => nextSortState(current, key))} className="px-4 py-2 text-left" />
                    </tr>
                  </thead>
                  <tbody>
                    {inscripcionesOrdenadas.map((ins) => (
                      <tr key={ins.id} className="border-t border-gray-100">
                        <td className="px-4 py-2">{ins.alumno}</td>
                        <td className="px-4 py-2 font-bold text-green-700">{formatearMoneda(ins.monto)}</td>
                        <td className="px-4 py-2">{ins.semanas}</td>
                        <td className="px-4 py-2">{formatearFechaDisplay(ins.fechaInicio)}</td>
                        <td className="px-4 py-2">{formatearFechaDisplay(ins.fechaFin)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Detalle de profesores */}
          <div>
            <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2 mb-3">
              <User className="h-5 w-5 text-blue-600" />
              Profesores asignados ({profesoresAsignados})
            </h2>
            {data.detalle.asignaciones.length === 0 ? (
              <p className="text-gray-500">No hay profesores asignados.</p>
            ) : (
              <div className="gl-table-scroll ">
                <table className="gl-data-table gl-data-table w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <SortableTableHead label="Profesor" sortKey="profesor" sortState={sortAsignaciones} onSort={(key) => setSortAsignaciones((current) => nextSortState(current, key))} className="px-4 py-2 text-left" />
                      <SortableTableHead label="Días" sortKey="dias" sortState={sortAsignaciones} onSort={(key) => setSortAsignaciones((current) => nextSortState(current, key))} className="px-4 py-2 text-left" />
                      <SortableTableHead label="Horas/día" sortKey="horasPorDia" sortState={sortAsignaciones} onSort={(key) => setSortAsignaciones((current) => nextSortState(current, key))} className="px-4 py-2 text-left" />
                      <SortableTableHead label="Semanas" sortKey="semanas" sortState={sortAsignaciones} onSort={(key) => setSortAsignaciones((current) => nextSortState(current, key))} className="px-4 py-2 text-left" />
                      <SortableTableHead label="Horas programadas" sortKey="horasProgramadas" sortState={sortAsignaciones} onSort={(key) => setSortAsignaciones((current) => nextSortState(current, key))} className="px-4 py-2 text-left" />
                    </tr>
                  </thead>
                  <tbody>
                    {asignacionesOrdenadas.map((asig, index) => (
                      <tr key={index} className="border-t border-gray-100">
                        <td className="px-4 py-2">{asig.profesor}</td>
                        <td className="px-4 py-2">{asig.dias.join(', ')}</td>
                        <td className="px-4 py-2">{asig.horasPorDia}</td>
                        <td className="px-4 py-2">{asig.semanas}</td>
                        <td className="px-4 py-2">{asig.horasProgramadas} h</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </BackgroundVideo>
  );
}