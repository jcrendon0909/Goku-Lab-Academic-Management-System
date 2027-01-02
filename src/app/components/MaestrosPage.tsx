import React, { useState, useEffect, useMemo } from "react";
import { nextSortState, sortRows, type SortState } from "../utils/tableSorting";
import { SortableTableHead } from "./ui/SortableTableHead";
import {
  getProfesores,
  crearProfesor,
  renombrarProfesor,
  actualizarEstatusProfesor,
  eliminarProfesor,
} from "../../services/api";
import { apiFetch } from "../../services/api";
import { formatearFechaDisplay } from "../../utils/fechas";

interface Profesor {
  idProfesor: string;
  nombre: string;
  estatus: "Activo" | "Inactivo";
  fechaNacimiento?: string | null;
  salarioPorHora?: number;
  tipoPago?: "por_hora" | "fijo_mensual";
  salarioMensual?: number;
}

export function MaestrosPage() {
  const [profesores, setProfesores] = useState<Profesor[]>([]);
  const [usuarios, setUsuarios] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstatus, setFiltroEstatus] = useState<"Activo" | "Inactivo" | "Todos">("Todos");
  const [sortConfig, setSortConfig] = useState<SortState | null>({ key: "nombre", direction: "asc" });

  const [nombre, setNombre] = useState("");
  const [fechaNacimiento, setFechaNacimiento] = useState("");
  const [tipoPago, setTipoPago] = useState<"por_hora" | "fijo_mensual">("por_hora");
  const [salarioPorHora, setSalarioPorHora] = useState(0);
  const [salarioMensual, setSalarioMensual] = useState(0);

  const [crearUsuario, setCrearUsuario] = useState(false);
  const [usuario, setUsuario] = useState("");
  const [password, setPassword] = useState("");

  const [editando, setEditando] = useState<string | null>(null);
  const [editNombre, setEditNombre] = useState("");
  const [editFechaNacimiento, setEditFechaNacimiento] = useState("");
  const [editTipoPago, setEditTipoPago] = useState<"por_hora" | "fijo_mensual">("por_hora");
  const [editSalarioPorHora, setEditSalarioPorHora] = useState(0);
  const [editSalarioMensual, setEditSalarioMensual] = useState(0);

  useEffect(() => {
    cargarProfesores();
    cargarUsuarios();
  }, []);

  const cargarProfesores = async () => {
    try {
      setLoading(true);
      const data = await getProfesores();
      setProfesores(data);
    } catch (err) {
      setError("Error al cargar maestros");
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const cargarUsuarios = async () => {
    try {
      const res = await apiFetch("/usuarios");
      const data = await res.json();
      if (res.ok) setUsuarios(data);
    } catch (error) {
      console.error("Error al cargar usuarios:", error);
    }
  };

  const profesoresVisibles = useMemo(() => {
    const termino = busqueda.trim().toLocaleLowerCase("es-MX");
    const filtrados = profesores.filter((prof) => {
      const estatusNormalizado = String(prof.estatus || "").toLocaleLowerCase("es-MX");
      const coincideEstatus = filtroEstatus === "Todos" || estatusNormalizado === filtroEstatus.toLocaleLowerCase("es-MX");
      const usuarioProf = obtenerUsuarioDeProfesor(prof.idProfesor) || "";
      const coincideBusqueda = !termino || [
        prof.idProfesor,
        prof.nombre,
        usuarioProf,
        prof.tipoPago === "fijo_mensual" ? "fijo mensual" : "por hora",
      ].some((valor) => String(valor || "").toLocaleLowerCase("es-MX").includes(termino));
      return coincideEstatus && coincideBusqueda;
    });
    return sortRows(filtrados, sortConfig, (prof, key) => {
      if (key === "usuario") return obtenerUsuarioDeProfesor(prof.idProfesor) || "";
      if (key === "salario") return prof.tipoPago === "fijo_mensual" ? prof.salarioMensual || 0 : prof.salarioPorHora || 0;
      if (key === "tipoPago") return prof.tipoPago === "fijo_mensual" ? "Fijo Mensual" : "Por Hora";
      return (prof as unknown as Record<string, unknown>)[key];
    });
  }, [profesores, usuarios, busqueda, filtroEstatus, sortConfig]);

  function obtenerUsuarioDeProfesor(idProfesor: string) {
    const usuarioEncontrado = usuarios.find((u) => u.idProfesor === idProfesor);
    return usuarioEncontrado ? usuarioEncontrado.usuario : null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        nombre: nombre.trim(),
        fechaNacimiento: fechaNacimiento || null,
        salarioPorHora: tipoPago === "por_hora" ? salarioPorHora : 0,
        tipoPago: tipoPago,
        salarioMensual: tipoPago === "fijo_mensual" ? salarioMensual : 0,
        crearUsuario: crearUsuario,
        usuario: crearUsuario ? usuario : undefined,
        password: crearUsuario ? password : undefined,
      };
      await crearProfesor(payload);
      setNombre("");
      setFechaNacimiento("");
      setTipoPago("por_hora");
      setSalarioPorHora(0);
      setSalarioMensual(0);
      setCrearUsuario(false);
      setUsuario("");
      setPassword("");
      await cargarProfesores();
      await cargarUsuarios();
    } catch (err) {
      setError("Error al crear maestro");
      console.error(err);
    }
  };

  const iniciarEdicion = (profesor: Profesor) => {
    setEditando(profesor.idProfesor);
    setEditNombre(profesor.nombre);
    setEditFechaNacimiento(profesor.fechaNacimiento ? String(profesor.fechaNacimiento).slice(0, 10) : "");
    setEditTipoPago(profesor.tipoPago || "por_hora");
    setEditSalarioPorHora(profesor.salarioPorHora || 0);
    setEditSalarioMensual(profesor.salarioMensual || 0);
  };

  const guardarEdicion = async (idProfesor: string) => {
    try {
      await renombrarProfesor(idProfesor, editNombre);
      const { actualizarDatosExtraProfesor } = await import("../../services/api");
      await actualizarDatosExtraProfesor(idProfesor, {
        fechaNacimiento: editFechaNacimiento || null,
        salarioPorHora: editTipoPago === "por_hora" ? editSalarioPorHora : 0,
        tipoPago: editTipoPago,
        salarioMensual: editTipoPago === "fijo_mensual" ? editSalarioMensual : 0,
      });
      setEditando(null);
      await cargarProfesores();
      await cargarUsuarios();
    } catch (err) {
      setError("Error al actualizar maestro");
      console.error(err);
    }
  };

  const toggleEstatus = async (idProfesor: string, estatusActual: "Activo" | "Inactivo") => {
    try {
      const nuevoEstatus = estatusActual === "Activo" ? "Inactivo" : "Activo";
      await actualizarEstatusProfesor(idProfesor, nuevoEstatus);
      await cargarProfesores();
      await cargarUsuarios();
    } catch (err) {
      setError("Error al cambiar estatus");
      console.error(err);
    }
  };

  const eliminar = async (idProfesor: string) => {
    if (!confirm("¿Seguro que deseas eliminar este maestro?")) return;
    try {
      await eliminarProfesor(idProfesor);
      await cargarProfesores();
      await cargarUsuarios();
    } catch (err) {
      setError("Error al eliminar maestro");
      console.error(err);
    }
  };

  if (loading) return <div className="p-4">Cargando...</div>;

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold mb-4">Gestión de Maestros</h1>

      {error && <div className="bg-red-100 text-red-700 p-2 rounded mb-4">{error}</div>}

      <form onSubmit={handleSubmit} className="mb-8 p-4 border rounded bg-gray-50">
        <h2 className="text-lg font-semibold mb-2">Nuevo Maestro</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <input
            type="text"
            placeholder="Nombre"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            className="border p-2 rounded"
            required
          />
          <input
            type="date"
            value={fechaNacimiento}
            onChange={(e) => setFechaNacimiento(e.target.value)}
            className="border p-2 rounded"
          />
          <select
            value={tipoPago}
            onChange={(e) => setTipoPago(e.target.value as "por_hora" | "fijo_mensual")}
            className="border p-2 rounded"
          >
            <option value="por_hora">Pago por hora</option>
            <option value="fijo_mensual">Pago fijo mensual</option>
          </select>
          {tipoPago === "por_hora" ? (
            <input
              type="number"
              step="0.01"
              placeholder="Salario por hora"
              value={salarioPorHora}
              onChange={(e) => setSalarioPorHora(parseFloat(e.target.value) || 0)}
              className="border p-2 rounded"
            />
          ) : (
            <input
              type="number"
              step="0.01"
              placeholder="Salario mensual"
              value={salarioMensual}
              onChange={(e) => setSalarioMensual(parseFloat(e.target.value) || 0)}
              className="border p-2 rounded"
            />
          )}
        </div>

        <div className="mt-4 border-t pt-4">
          <h3 className="text-md font-semibold mb-2">Crear usuario para este profesor (opcional)</h3>
          <div className="flex items-center gap-2 mb-2">
            <input
              type="checkbox"
              checked={crearUsuario}
              onChange={(e) => setCrearUsuario(e.target.checked)}
              className="h-4 w-4"
            />
            <label>Crear usuario</label>
          </div>
          {crearUsuario && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <input
                type="text"
                placeholder="Usuario (ej. nombre.apellido)"
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                className="border p-2 rounded"
                required={crearUsuario}
              />
              <input
                type="password"
                placeholder="Contraseña"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="border p-2 rounded"
                required={crearUsuario}
              />
            </div>
          )}
        </div>

        <button
          type="submit"
          className="mt-4 bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 w-full md:w-auto"
        >
          Crear Maestro
        </button>
      </form>

      <div className="gl-filter-toolbar mb-4 rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
        <input
          type="search"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder="Buscar por ID, nombre o usuario..."
          aria-label="Buscar maestros"
          className="gl-filter-control w-full sm:max-w-md"
        />
        <select
          value={filtroEstatus}
          onChange={(e) => setFiltroEstatus(e.target.value as "Activo" | "Inactivo" | "Todos")}
          aria-label="Filtrar maestros por estatus"
          className="gl-filter-control w-full sm:w-auto"
        >
          <option value="Todos">Todos los estatus</option>
          <option value="Activo">Activos</option>
          <option value="Inactivo">Inactivos</option>
        </select>
        <span className="ml-auto text-sm text-gray-500">{profesoresVisibles.length} de {profesores.length} maestros</span>
      </div>

      <div className="gl-table-scroll rounded-xl border border-gray-200 bg-white shadow-sm">
        <table className="gl-data-table text-sm">
          <thead className="bg-gray-100">
            <tr>
              <SortableTableHead label="ID" sortKey="idProfesor" sortState={sortConfig} onSort={(key) => setSortConfig((current) => nextSortState(current, key))} className="p-2 text-left" />
              <SortableTableHead label="Nombre" sortKey="nombre" sortState={sortConfig} onSort={(key) => setSortConfig((current) => nextSortState(current, key))} className="p-2 text-left" />
              <SortableTableHead label="Fecha Nac." sortKey="fechaNacimiento" sortState={sortConfig} onSort={(key) => setSortConfig((current) => nextSortState(current, key))} className="p-2 text-left" />
              <SortableTableHead label="Tipo Pago" sortKey="tipoPago" sortState={sortConfig} onSort={(key) => setSortConfig((current) => nextSortState(current, key))} className="p-2 text-left" />
              <SortableTableHead label="Salario" sortKey="salario" sortState={sortConfig} onSort={(key) => setSortConfig((current) => nextSortState(current, key))} align="right" className="p-2 text-right" />
              <SortableTableHead label="Usuario" sortKey="usuario" sortState={sortConfig} onSort={(key) => setSortConfig((current) => nextSortState(current, key))} className="p-2 text-left" />
              <SortableTableHead label="Estatus" sortKey="estatus" sortState={sortConfig} onSort={(key) => setSortConfig((current) => nextSortState(current, key))} className="p-2 text-left" />
              <th className="p-2 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {profesoresVisibles.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-gray-500">
                  No se encontraron maestros con los filtros seleccionados.
                </td>
              </tr>
            ) : profesoresVisibles.map((prof) => {
              const usuarioProf = obtenerUsuarioDeProfesor(prof.idProfesor);
              return (
                <tr key={prof.idProfesor} className="border-t">
                  {editando === prof.idProfesor ? (
                    // Fila de edición
                    <>
                      <td className="p-2 border">{prof.idProfesor}</td>
                      <td className="p-2 border">
                        <input
                          type="text"
                          value={editNombre}
                          onChange={(e) => setEditNombre(e.target.value)}
                          className="border p-1 rounded w-full"
                        />
                      </td>
                      <td className="p-2 border">
                        <input
                          type="date"
                          value={editFechaNacimiento}
                          onChange={(e) => setEditFechaNacimiento(e.target.value)}
                          className="border p-1 rounded w-full"
                        />
                      </td>
                      <td className="p-2 border">
                        <select
                          value={editTipoPago}
                          onChange={(e) => setEditTipoPago(e.target.value as "por_hora" | "fijo_mensual")}
                          className="border p-1 rounded w-full"
                        >
                          <option value="por_hora">Por hora</option>
                          <option value="fijo_mensual">Fijo mensual</option>
                        </select>
                      </td>
                      <td className="p-2 border">
                        {editTipoPago === "por_hora" ? (
                          <input
                            type="number"
                            step="0.01"
                            value={editSalarioPorHora}
                            onChange={(e) => setEditSalarioPorHora(parseFloat(e.target.value) || 0)}
                            className="border p-1 rounded w-full"
                          />
                        ) : (
                          <input
                            type="number"
                            step="0.01"
                            value={editSalarioMensual}
                            onChange={(e) => setEditSalarioMensual(parseFloat(e.target.value) || 0)}
                            className="border p-1 rounded w-full"
                          />
                        )}
                      </td>
                      <td className="p-2 border">{usuarioProf || 'Sin usuario'}</td>
                      <td className="p-2 border">{prof.estatus}</td>
                      <td className="p-2 border">
                        <button
                          onClick={() => guardarEdicion(prof.idProfesor)}
                          className="bg-green-600 text-white px-2 py-1 rounded mr-1"
                        >
                          Guardar
                        </button>
                        <button
                          onClick={() => setEditando(null)}
                          className="bg-gray-400 text-white px-2 py-1 rounded"
                        >
                          Cancelar
                        </button>
                      </td>
                    </>
                  ) : (
                    // Fila normal
                    <>
                      <td className="p-2 border">{prof.idProfesor}</td>
                      <td className="p-2 border">{prof.nombre}</td>
                      <td className="p-2 border">{prof.fechaNacimiento ? formatearFechaDisplay(prof.fechaNacimiento) : "-"}</td>
                      <td className="p-2 border">{prof.tipoPago === "fijo_mensual" ? "Fijo Mensual" : "Por Hora"}</td>
                      <td className="p-2 border">
                        {prof.tipoPago === "fijo_mensual" ? `$${prof.salarioMensual}` : `$${prof.salarioPorHora}/h`}
                      </td>
                      <td className="p-2 border">{usuarioProf || 'Sin usuario'}</td>
                      <td className="p-2 border">{prof.estatus}</td>
                      <td className="p-2 border">
                        <button
                          onClick={() => iniciarEdicion(prof)}
                          className="bg-blue-600 text-white px-2 py-1 rounded mr-1"
                        >
                          Editar
                        </button>
                        <button
                          onClick={() => toggleEstatus(prof.idProfesor, prof.estatus)}
                          className={`px-2 py-1 rounded mr-1 ${
                            prof.estatus === "Activo" ? "bg-yellow-600" : "bg-green-600"
                          } text-white`}
                        >
                          {prof.estatus === "Activo" ? "Desactivar" : "Activar"}
                        </button>
                        <button
                          onClick={() => eliminar(prof.idProfesor)}
                          className="bg-red-600 text-white px-2 py-1 rounded"
                        >
                          Eliminar
                        </button>
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}