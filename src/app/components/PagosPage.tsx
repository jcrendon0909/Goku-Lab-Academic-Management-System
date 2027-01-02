import React, { useCallback, useEffect, useState, useRef } from 'react';
import { PaymentRow } from '../components/PaymentRow';
import { RegisterPaymentModal } from '../components/RegisterPaymentModal';
import { EditAbonoModal } from '../components/EditAbonoModal';
import { apiFetch, registrarAbono, editarAbono, anularAbono, aplicarSaldoAbono } from '../../services/api';
import { toast } from "sonner";
import { useSyncDataReload } from '../../utils/dataSync';
import { fechaHoyMexico } from '../../utils/fechas';

export function PagosPage() {
    // ===== ESTADO =====
    const [pagos, setPagos] = useState<any[]>([]);
    const [cargando, setCargando] = useState(true);
    const [vista, setVista] = useState<'control' | 'registro' | 'proximos'>('control');

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [selectedPayment, setSelectedPayment] = useState<any>(null);
    const [showEditModal, setShowEditModal] = useState(false);
    const [abonoParaEditar, setAbonoParaEditar] = useState<any>(null);
    const registrarAbonoEnCurso = useRef(false);
    const aplicarCreditoKeys = useRef(new Map<string, string>());

    // Filtros
    const [busquedaAlumno, setBusquedaAlumno] = useState('');
    const [fechaInicio, setFechaInicio] = useState('');
    const [fechaFin, setFechaFin] = useState('');
    const [criterioFechaPagados, setCriterioFechaPagados] = useState<'limite' | 'real'>('real');

    // Paginación
    const [page, setPage] = useState(1);
    const [totalPages, setTotalPages] = useState(0);
    const [totalItems, setTotalItems] = useState(0);
    const [limit] = useState(50);

    // Filtros de mes y año (por defecto mes/año actual)
    const hoyCalendario = fechaHoyMexico();
    const [mesFiltro, setMesFiltro] = useState<number>(Number(hoyCalendario.slice(5, 7)));
    const [anioFiltro, setAnioFiltro] = useState<number>(Number(hoyCalendario.slice(0, 4)));

    // Totales calculados desde el backend
    const [totales, setTotales] = useState({
        totalPorRecolectar: 0,
        totalRecolectado: 0
    });

    // ============================================================
    // DEBOUNCE PARA BÚSQUEDA (retraso de 500ms)
    // ============================================================
    const debounceTimeout = useRef<NodeJS.Timeout | null>(null);
    const [busquedaDebounced, setBusquedaDebounced] = useState('');

    const handleBusquedaChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const valor = e.target.value;
        setBusquedaAlumno(valor);
        if (debounceTimeout.current) {
            clearTimeout(debounceTimeout.current);
        }
        debounceTimeout.current = setTimeout(() => {
            setBusquedaDebounced(valor);
        }, 500);
    };

    useEffect(() => {
        return () => {
            if (debounceTimeout.current) {
                clearTimeout(debounceTimeout.current);
            }
        };
    }, []);

    // ============================================================
    // CARGA DE DATOS OPTIMIZADA (CON FILTROS Y PAGINACIÓN)
    // ============================================================
    const cargarDatos = useCallback(async () => {
        try {
            setCargando(true);
            const params = new URLSearchParams();
            params.append('mes', String(mesFiltro));
            params.append('anio', String(anioFiltro));
            params.append('vista', vista);
            params.append('page', String(page));
            params.append('limit', String(limit));
            if (busquedaDebounced) {
                params.append('busqueda', busquedaDebounced);
            }

            const res = await apiFetch(`/pagos/lista-completa?${params.toString()}`);
            const result = await res.json();

            let pagosData = result.data || result;
            if (!Array.isArray(pagosData)) {
                console.warn('La respuesta no es un array, se esperaba un array de pagos:', pagosData);
                pagosData = [];
            }

            // ✅ Procesar pagos SIN redistribución
            const pagosProcesados = pagosData.map((pago: any) => {
                // Ya no hacemos redistribución; usamos los valores del backend
                const periodos = (pago.periodosMensuales || []).sort((a: any, b: any) => {
                    return new Date(a.vencimiento).getTime() - new Date(b.vencimiento).getTime();
                });

                const totalMonto = periodos.reduce((sum: number, m: any) => sum + (m.monto || 0), 0);
                const totalPagado = periodos.reduce((sum: number, m: any) => sum + (m.pagado || 0), 0);
                const saldoTotal = Math.max(0, totalMonto - totalPagado);
                const statusGeneral = saldoTotal === 0 ? "Pagado" : (totalPagado > 0 ? "Parcial" : "Pendiente");

                return {
                    ...pago,
                    periodosMensuales: periodos,
                    montoTotal: totalMonto,
                    montoPagado: totalPagado,
                    saldo: saldoTotal,
                    status: statusGeneral,
                };
            });

            setPagos(pagosProcesados);
            setTotalPages(result.pagination?.pages || 0);
            setTotalItems(result.pagination?.total || 0);
            setTotales(result.totales || { totalPorRecolectar: 0, totalRecolectado: 0 });

            setCargando(false);
        } catch (error) {
            console.error("Error al cargar pagos:", error);
            toast.error('Error al cargar pagos');
            setCargando(false);
        }
    }, [mesFiltro, anioFiltro, busquedaDebounced, vista, page, limit]);

    useEffect(() => {
        cargarDatos();
    }, [cargarDatos]);

    useSyncDataReload(cargarDatos);

    useEffect(() => {
        setPage(1);
    }, [busquedaDebounced, vista, mesFiltro, anioFiltro]);

    // ============================================================
    // HANDLE CONFIRMAR PAGO
    // ============================================================
    const handleConfirmarPago = async (
        pagoId: string,
        monto: number,
        metodo: string,
        fechaAbono: string,
        idAlumno: string,
        grupoId: string,
        nombreAlumno: string,
        idempotencyKey: string,
        nuevoMontoMensual?: number,
        esDescuento?: boolean,
        descuentoPorcentaje?: number
    ) => {
        if (registrarAbonoEnCurso.current) return;
        registrarAbonoEnCurso.current = true;
        try {
            const datosAbono = {
                pagoId,
                montoAbono: monto,
                nombreAlumno,
                metodoAbono: metodo,
                fechaAbono,
                idAlumno,
                grupoId,
                nuevoMontoMensual: nuevoMontoMensual || null,
                esDescuento: esDescuento || false,
                descuentoPorcentaje: descuentoPorcentaje || 0,
                idempotencyKey
            };
            let resultado;
            try {
                resultado = await registrarAbono(datosAbono);
            } catch (error: any) {
                if (error.code !== "POSSIBLE_DUPLICATE") throw error;
                const posible = error.possibleDuplicate;
                const detalle = posible?.abonoId
                    ? `Movimiento similar: ${posible.abonoId} · ${Number(posible.montoAbono || 0).toLocaleString("es-MX")} · ${posible.metodoAbono || "sin método"}.`
                    : error.message;
                const confirmar = window.confirm(
                    `${error.message}\n\n${detalle}\n\nSi son dos pagos distintos, confirma para registrar este segundo movimiento.`
                );
                if (!confirmar) return;
                // La misma clave identifica este intento; el backend registra que el
                // administrador autorizó explícitamente el posible duplicado.
                resultado = await registrarAbono({
                    ...datosAbono,
                    confirmarPosibleDuplicado: true
                });
            }
            const saldoNoAplicado = Number(resultado?.saldoNoAplicado) || 0;
            const periodosCubiertos = Array.isArray(resultado?.aplicaciones) ? resultado.aplicaciones.length : 0;
            toast.success(saldoNoAplicado > 0
                ? `Abono registrado. ${periodosCubiertos} periodos actualizados; ${saldoNoAplicado.toLocaleString('es-MX')} quedó como saldo no aplicado.`
                : `Abono registrado y aplicado a ${periodosCubiertos} periodo(s).`);
            setIsModalOpen(false);
            cargarDatos();
        } catch (error: any) {
            toast.error("Error al registrar: " + error.message);
        } finally {
            registrarAbonoEnCurso.current = false;
        }
    };

    const handleAplicarCredito = async (abono: any) => {
        const abonoId = String(abono?.abonoId || "");
        if (!abonoId) return;
        let idempotencyKey = aplicarCreditoKeys.current.get(abonoId);
        if (!idempotencyKey) {
            idempotencyKey = crypto.randomUUID();
            aplicarCreditoKeys.current.set(abonoId, idempotencyKey);
        }
        try {
            const resultado = await aplicarSaldoAbono(abonoId, idempotencyKey);
            aplicarCreditoKeys.current.delete(abonoId);
            const montoAplicado = Number(resultado?.montoAplicado) || 0;
            const saldoRestante = Number(resultado?.saldoNoAplicado) || 0;
            toast.success(
                `Crédito aplicado: ${montoAplicado.toLocaleString("es-MX")}. Saldo restante: ${saldoRestante.toLocaleString("es-MX")}.`
            );
            await cargarDatos();
        } catch (error: any) {
            // Se conserva la clave: si el servidor confirmó pero se perdió la respuesta,
            // el siguiente intento recuperará la misma operación sin volver a aplicarla.
            toast.error(error.message || "No se pudo aplicar el crédito.");
        }
    };

    const handleEditarAbono = (abono: any) => {
        setAbonoParaEditar(abono);
        setShowEditModal(true);
    };

    const handleConfirmarEdicion = async (abonoId: string, data: any) => {
        try {
            await editarAbono(abonoId, data);
            toast.success('Abono actualizado correctamente');
            await cargarDatos();
        } catch (error: any) {
            toast.error(error.message || 'Error al editar abono');
            throw error;
        }
    };

    const handleAnularAbono = async (abono: any) => {
        const confirmar = window.confirm(
            `Se anulará el movimiento ${abono.abonoId} y se recalcularán todas las mensualidades que cubre. ¿Deseas continuar?`
        );
        if (!confirmar) return;
        const motivo = window.prompt(
            `Motivo para anular el movimiento ${abono.abonoId}:`,
            'Corrección de captura'
        );
        if (motivo === null) return;
        if (!motivo.trim()) {
            toast.error('Es necesario indicar el motivo de anulación');
            return;
        }
        try {
            await anularAbono(abono.abonoId, motivo.trim());
            toast.success('Movimiento anulado y mensualidades recalculadas');
            await cargarDatos();
        } catch (error: any) {
            toast.error(error.message || 'Error al anular abono');
        }
    };

    // ============================================================
    // RENDER
    // ============================================================
    if (cargando) {
        return (
            <div className="flex items-center justify-center min-h-full">
                <div className="text-center">
                    <div className="animate-spin rounded-full h-16 w-16 border-t-4 border-b-4 border-[#26AAA3] mx-auto mb-4"></div>
                    <p className="text-gray-600 font-bold">Cargando pagos...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="bg-gray-50 min-h-full w-full pt-4 sm:pt-12">
            <header className="relative overflow-hidden border-b border-cyan-100 bg-[linear-gradient(120deg,#eefbff_0%,#d9f3ff_48%,#8fd6f3_100%)] px-4 sm:px-6 py-5 shadow-sm">
                <div className="absolute right-10 top-0 h-24 w-24 rounded-full border-[18px] border-white/40" />
                <div className="relative mx-auto flex w-full max-w-none flex-col items-stretch gap-4 px-0 sm:px-4 xl:flex-row xl:items-center xl:justify-between xl:gap-6 lg:px-10">
                    <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                        <img src="/logo-goku-lab.png" alt="Goku Lab" className="h-16 w-16 sm:h-20 sm:w-20 flex-shrink-0 object-contain drop-shadow-md" />
                        <div className="min-w-0">
                            <h1 className="text-2xl sm:text-3xl font-black leading-none text-[#0078D7]">Goku Lab</h1>
                            <p className="mt-1 text-sm sm:text-base font-black leading-tight">
                                <span className="text-[#FFC400]">Juega, </span><span className="text-[#EF2D2D]">Aprende </span><span className="text-[#0078D7]">y </span><span className="text-[#2FB34A]">Emprende</span>
                            </p>
                            <p className="mt-1 text-sm font-black text-[#003B73]">Sistema de Gestión Académica</p>
                        </div>
                    </div>
                    <div className="flex w-full min-w-0 overflow-x-auto rounded-xl border border-cyan-100 bg-white/80 p-1 shadow-sm gap-1 xl:w-auto xl:flex-shrink-0">
                        <button
                            onClick={() => setVista('control')}
                            className={`flex-shrink-0 rounded-lg px-3 sm:px-6 py-2 text-xs font-black transition-all ${vista === 'control' ? 'bg-[#0047B8] text-white shadow-md shadow-blue-900/15' : 'text-gray-500 hover:bg-cyan-50 hover:text-cyan-700'}`}
                        >
                            PENDIENTES
                        </button>
                        <button
                            onClick={() => setVista('registro')}
                            className={`flex-shrink-0 rounded-lg px-3 sm:px-6 py-2 text-xs font-black transition-all ${vista === 'registro' ? 'bg-emerald-500 text-white shadow-md shadow-emerald-900/15' : 'text-gray-500 hover:bg-emerald-50 hover:text-emerald-700'}`}
                        >
                            PAGADOS
                        </button>
                        <button
                            onClick={() => setVista('proximos')}
                            className={`flex-shrink-0 rounded-lg px-3 sm:px-6 py-2 text-xs font-black transition-all ${vista === 'proximos' ? 'bg-purple-600 text-white shadow-md shadow-purple-900/15' : 'text-gray-500 hover:bg-purple-50 hover:text-purple-700'}`}
                        >
                            PRÓXIMOS
                        </button>
                    </div>
                </div>
            </header>

            <div className="max-w-6xl mx-auto space-y-6 py-8 px-4 lg:px-0">
                <div className="bg-white border rounded-2xl p-5 shadow-sm grid grid-cols-1 md:grid-cols-5 gap-4 items-end">
                    <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Buscar Alumno</label>
                        <input
                            type="text"
                            placeholder="Escribe el nombre..."
                            value={busquedaAlumno}
                            onChange={handleBusquedaChange}
                            className="gl-filter-control w-full bg-gray-50 text-xs font-semibold"
                        />
                        {busquedaAlumno && busquedaAlumno !== busquedaDebounced && (
                            <p className="text-[10px] text-gray-400 italic">Buscando...</p>
                        )}
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Mes</label>
                        <select
                            value={mesFiltro}
                            onChange={(e) => setMesFiltro(Number(e.target.value))}
                            className="gl-filter-control w-full bg-gray-50 text-xs font-semibold"
                        >
                            {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                                <option key={m} value={m}>
                                    {new Date(2026, m - 1, 1).toLocaleDateString('es-MX', { month: 'long' })}
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Año</label>
                        <input
                            type="number"
                            value={anioFiltro}
                            onChange={(e) => setAnioFiltro(Number(e.target.value))}
                            className="gl-filter-control w-full bg-gray-50 text-xs font-semibold"
                            min={2020}
                            max={2030}
                        />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Desde fecha</label>
                        <input
                            type="date"
                            value={fechaInicio}
                            onChange={(e) => setFechaInicio(e.target.value)}
                            className="gl-filter-control w-full bg-gray-50 text-xs font-semibold"
                        />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Hasta fecha</label>
                        <input
                            type="date"
                            value={fechaFin}
                            onChange={(e) => setFechaFin(e.target.value)}
                            className="gl-filter-control w-full bg-gray-50 text-xs font-semibold"
                        />
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div className="bg-cyan-50 border border-cyan-100 rounded-2xl p-4 shadow-sm">
                        <p className="text-[10px] font-bold text-cyan-600 uppercase tracking-wider">Adeudo del mes</p>
                        <p className="text-2xl font-black text-cyan-900 mt-1">
                            ${totales.totalPorRecolectar.toLocaleString('es-MX')}
                        </p>
                    </div>
                    <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-4 shadow-sm">
                        <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">Recibido en el mes</p>
                        <p className="text-2xl font-black text-emerald-900 mt-1">
                            ${totales.totalRecolectado.toLocaleString('es-MX')}
                        </p>
                    </div>
                    <div className="bg-purple-50 border border-purple-100 rounded-2xl p-4 shadow-sm col-span-2">
                        <p className="text-[10px] font-bold text-purple-600 uppercase tracking-wider">Resumen</p>
                        <p className="text-sm font-medium text-gray-700 mt-1">
                            {totalItems} registros • Página {page} de {totalPages || 1}
                        </p>
                    </div>
                </div>

                <div className="flex flex-col gap-4">
                    {pagos.length > 0 ? (
                        pagos.map((p) => (
                            <PaymentRow
                                key={p.id}
                                payment={p}
                                vista={vista}
                                onRegisterPayment={(mesElegido) => {
                                    const pagoId = mesElegido.pagoId || p.pagoId || p.id;
                                    const grupoId = mesElegido.grupoId || p.grupoId;
                                    setSelectedPayment({
                                        ...p,
                                        saldo: mesElegido.saldo,
                                        montoTotal: mesElegido.monto,
                                        montoOriginal: mesElegido.montoOriginal ?? mesElegido.monto,
                                        id: p.id,
                                        pagoId: pagoId,
                                        idAlumno: p.idAlumno,
                                        grupoId: grupoId,
                                        nombreAlumno: p.nombreAlumno,
                                        claveMes: mesElegido.clave
                                    });
                                    setIsModalOpen(true);
                                }}
                                onChangePaymentDate={() => {}}
                                onEditarAbono={handleEditarAbono}
                                onAnularAbono={handleAnularAbono}
                                onApplyCredit={handleAplicarCredito}
                            />
                        ))
                    ) : (
                        <div className="py-20 text-center bg-white rounded-2xl border-2 border-dashed border-gray-200">
                            <p className="text-gray-400 font-medium">No se encontraron registros con los filtros aplicados.</p>
                        </div>
                    )}
                </div>

                {totalPages > 1 && (
                    <div className="flex justify-center items-center gap-4 mt-4">
                        <button
                            onClick={() => setPage(p => Math.max(1, p - 1))}
                            disabled={page <= 1}
                            className="px-4 py-2 bg-white border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                            Anterior
                        </button>
                        <span className="text-sm text-gray-600">
                            Página {page} de {totalPages}
                        </span>
                        <button
                            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                            disabled={page >= totalPages}
                            className="px-4 py-2 bg-white border border-gray-200 rounded-lg text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                            Siguiente
                        </button>
                    </div>
                )}

                {isModalOpen && selectedPayment && (
                    <RegisterPaymentModal
                        payment={selectedPayment}
                        onClose={() => setIsModalOpen(false)}
                        onConfirm={handleConfirmarPago}
                    />
                )}

                {showEditModal && abonoParaEditar && (
                    <EditAbonoModal
                        abono={abonoParaEditar}
                        onClose={() => {
                            setShowEditModal(false);
                            setAbonoParaEditar(null);
                        }}
                        onConfirm={handleConfirmarEdicion}
                    />
                )}
            </div>
        </div>
    );
}