import React from "react";
import { Link } from "react-router-dom";
import {
  Users, CreditCard, Wallet, Sun, AlertCircle, TrendingUp,
  Calendar, CheckCircle2, ChevronRight, Activity
} from "lucide-react";

export function Dashboard() {
  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Panel de Control</h1>
          <p className="text-gray-500 text-sm mt-1">Accesos operativos y financieros de GōkuLab</p>
        </div>
        <Link to="/reportes/global" className="px-4 py-2 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-gray-800 transition-colors flex items-center gap-2 shadow-sm">
          <TrendingUp className="w-4 h-4" /> Ver Reporte Global
        </Link>
      </div>

      {/* No mostrar métricas de ejemplo como si fueran cifras reales. */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard to="/reportes/global" titulo="Ingresos y egresos" descripcion="Consultar cifras del periodo" icon={<Wallet className="w-6 h-6" />} color="text-emerald-600" bg="bg-emerald-50" />
        <KpiCard to="/alumnos" titulo="Alumnos" descripcion="Consultar padrón y estatus" icon={<Users className="w-6 h-6" />} color="text-blue-600" bg="bg-blue-50" />
        <KpiCard to="/cursos-verano" titulo="GōkuLab Experiences" descripcion="Consultar cursos y cobros" icon={<Sun className="w-6 h-6" />} color="text-orange-600" bg="bg-orange-50" />
        <KpiCard to="/reportes/cobranza" titulo="Cobranza" descripcion="Consultar adeudos y pagos" icon={<CreditCard className="w-6 h-6" />} color="text-purple-600" bg="bg-purple-50" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
            <h2 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#26AAA3]" /> Operación académica
            </h2>
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 bg-gray-50 rounded-lg border border-gray-100">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center shadow-sm flex-shrink-0">
                    <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900">Clases y asistencia</p>
                    <p className="text-sm text-gray-500">Consultar calendario y pasar lista</p>
                  </div>
                </div>
                <Link to="/asistencia" className="text-sm font-medium text-[#26AAA3] hover:underline flex items-center justify-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                  Abrir asistencia <ChevronRight className="w-4 h-4 ml-1" />
                </Link>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3 bg-gray-50 rounded-lg border border-gray-100">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 bg-white rounded-full flex items-center justify-center shadow-sm flex-shrink-0">
                    <AlertCircle className="w-5 h-5 text-amber-500" />
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900">Pagos y mensualidades</p>
                    <p className="text-sm text-gray-500">Revisar cargos, abonos y saldos pendientes</p>
                  </div>
                </div>
                <Link to="/pagos" className="text-sm font-medium text-[#26AAA3] hover:underline flex items-center justify-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                  Abrir pagos <ChevronRight className="w-4 h-4 ml-1" />
                </Link>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
            <h2 className="text-lg font-bold text-gray-900 mb-4">Accesos Rápidos</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <QuickLink to="/alumnos" label="Alumnos" icon={<Users />} />
              <QuickLink to="/pagos" label="Pagos" icon={<CreditCard />} />
              <QuickLink to="/calendario" label="Calendario" icon={<Calendar />} />
              <QuickLink to="/cursos-verano" label="Experiences" icon={<Sun />} />
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="bg-gradient-to-br from-[#1E293B] to-[#334155] rounded-xl shadow-lg p-5 text-white">
            <h2 className="text-lg font-bold mb-2">Inteligencia de Negocio</h2>
            <p className="text-sm text-gray-300 mb-4">Consulta rentabilidad, cobranza y resultados financieros con los criterios del sistema.</p>
            <Link to="/reportes/rentabilidad" className="block w-full text-center py-2 bg-white/10 hover:bg-white/20 rounded-lg text-sm font-medium transition-colors">
              Ver Rentabilidad
            </Link>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
            <h2 className="text-lg font-bold text-gray-900 mb-3">Revisiones recomendadas</h2>
            <ul className="space-y-3 text-sm">
              <li className="flex gap-3">
                <div className="w-2 h-2 mt-1.5 rounded-full bg-orange-400 flex-shrink-0" />
                <p className="text-gray-600"><Link to="/reportes/cobranza" className="font-medium text-gray-900 hover:text-[#26AAA3]">Cobranza:</Link> revisar mensualidades vencidas y créditos disponibles.</p>
              </li>
              <li className="flex gap-3">
                <div className="w-2 h-2 mt-1.5 rounded-full bg-blue-400 flex-shrink-0" />
                <p className="text-gray-600"><Link to="/reportes/rentabilidad" className="font-medium text-gray-900 hover:text-[#26AAA3]">Rentabilidad:</Link> revisar ingresos y pagos a profesores.</p>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

function KpiCard({ to, titulo, descripcion, icon, color, bg }: {
  to: string;
  titulo: string;
  descripcion: string;
  icon: React.ReactNode;
  color: string;
  bg: string;
}) {
  return (
    <Link to={to} className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm flex items-start justify-between gap-3 hover:shadow-md hover:border-gray-300 transition-all min-w-0">
      <div className="min-w-0">
        <p className="text-sm font-medium text-gray-500 mb-1">{titulo}</p>
        <p className="text-sm font-semibold text-gray-900">{descripcion}</p>
      </div>
      <div className={"p-3 rounded-lg flex-shrink-0 " + bg + " " + color}>
        {icon}
      </div>
    </Link>
  );
}

function QuickLink({ to, label, icon }: { to: string, label: string, icon: React.ReactNode }) {
  return (
    <Link to={to} className="flex flex-col items-center justify-center p-4 bg-gray-50 hover:bg-gray-100 rounded-xl border border-gray-100 transition-colors group">
      <div className="text-gray-400 group-hover:text-[#26AAA3] transition-colors mb-2">
        {icon}
      </div>
      <span className="text-sm font-medium text-gray-700 group-hover:text-gray-900">{label}</span>
    </Link>
  );
}
