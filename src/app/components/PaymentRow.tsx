import * as React from "react";
import { fechaHoyMexico, formatearFechaDisplay } from "../../utils/fechas";

const formatearFecha = (fechaIso: string) => {
    if (!fechaIso) return "Sin fecha";
    return formatearFechaDisplay(fechaIso);
};

const formatearMonto = (monto: number) => {
    return Number(monto || 0).toLocaleString('es-MX');
};

const estaVencido = (fechaIso: string, status: string) => {
    if (!fechaIso) return false;
    const hoy = fechaHoyMexico();
    const limite = String(fechaIso).slice(0, 10);
    return limite < hoy && status !== "Pagado";
};

interface PaymentRowProps {
    payment: any;
    vista?: 'control' | 'registro' | 'proximos';
    onRegisterPayment: (mesElegido?: any) => void;
    onChangePaymentDate: () => void;
    onPrintReceipt?: (mes: any) => void;
    onEditarAbono?: (abono: any) => void;
    onAnularAbono?: (abono: any) => void;
    onApplyCredit?: (abono: any) => Promise<void>;
}

export function PaymentRow({ 
    payment, 
    vista, 
    onRegisterPayment, 
    onChangePaymentDate, 
    onPrintReceipt,
    onEditarAbono,
    onAnularAbono,
    onApplyCredit
}: PaymentRowProps) {
    const [aplicandoCreditoId, setAplicandoCreditoId] = React.useState<string | null>(null);
    const isPaid = payment.status === "Pagado" || vista === 'registro';
    const esProgramado = payment.status === "Programado" || payment.cobroProgramado;
    const periodosRaw = payment.periodosMensuales || [];

    const hoy = fechaHoyMexico();
    const [anioHoy, mesHoy] = hoy.split("-").map(Number);
    const totalMesesHoy = anioHoy * 12 + mesHoy - 1;

    // Los totales deben usar el mismo conjunto de periodos: si se suman
    // anticipos de meses futuros contra solo cargos vencidos, el resumen muestra
    // más abonado que total y oculta el adeudo real.
    const periodosParaTotales = periodosRaw.filter((m: any) => {
        if (!m.vencimiento) return false;
        const [anioVence, mesVence] = String(m.vencimiento).slice(0, 7).split("-").map(Number);
        const totalMesesVence = anioVence * 12 + mesVence - 1;
        if (vista === "registro") return m.status === "Pagado";
        if (vista === "proximos") return totalMesesVence > totalMesesHoy;
        return totalMesesVence <= totalMesesHoy && m.status !== "Programado";
    });

    const totalGlobalMonto = periodosRaw.length > 0
        ? periodosParaTotales.reduce((sum: number, m: any) => sum + (Number(m.monto) || 0), 0)
        : (payment.montoTotal || 0);
    const totalGlobalPagado = periodosRaw.length > 0
        ? periodosParaTotales.reduce((sum: number, m: any) => sum + (Number(m.pagado) || 0), 0)
        : (payment.montoPagado || 0);
    const totalGlobalAdeudo = periodosRaw.length > 0
        ? periodosParaTotales.reduce((sum: number, m: any) => sum + (Number(m.saldo) || 0), 0)
        : Math.max(0, totalGlobalMonto - totalGlobalPagado);

    const mesesAMostrar = periodosRaw.filter((m: any) => {
        if (!m.vencimiento) return false;
        const [anioVence, mesVence] = String(m.vencimiento).slice(0, 7).split("-").map(Number);
        const totalMesesVence = anioVence * 12 + mesVence - 1;

        if (vista === 'registro') {
            return m.status === "Pagado";
        } else if (vista === 'proximos') {
            return totalMesesVence > totalMesesHoy && m.status !== "Pagado";
        } else {
            return totalMesesVence <= totalMesesHoy && m.status !== "Pagado";
        }
    });

    const primerMesPendienteIndex = periodosRaw.findIndex((m: any) =>
        m.status === "Pendiente" || m.status === "Parcial"
    );

    const vencido = !esProgramado && estaVencido(payment.fechaLimite, payment.status);
    const movimientosConCredito = (payment.movimientosAbono || []).filter(
        (movimiento: any) => Number(movimiento.saldoNoAplicado) > 0
    );
    const saldoDisponible = movimientosConCredito.reduce(
        (total: number, movimiento: any) => total + Number(movimiento.saldoNoAplicado || 0),
        0
    );

    const handleEditarAbono = (abono: any) => {
        if (!onEditarAbono || !abono?.abonoId) return;
        // Enviar el movimiento persistido, no construir un abono ficticio
        // a partir del importe aplicado a una sola mensualidad.
        onEditarAbono(abono);
    };

    return (
        <div className="rounded-xl border bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-6 flex-1 flex-wrap">
                    <div className="flex flex-col min-w-[120px]">
                        <span className="text-[10px] font-bold text-cyan-600 uppercase">
                            {isPaid ? "Último Pago" : "Próximo Vencimiento"}
                        </span>
                        <span className={`text-sm font-bold ${vencido ? 'text-red-500' : 'text-gray-900'}`}>
                            {formatearFecha(payment.fechaLimite)}
                        </span>
                    </div>

                    {isPaid && (
                        <>
                            <div className="flex flex-col min-w-[100px]">
                                <span className="text-[10px] font-bold text-emerald-600 uppercase">Pago Real</span>
                                <span className="text-sm font-bold text-emerald-700">
                                    {payment.fechaPagoReal ? formatearFecha(payment.fechaPagoReal) : "N/A"}
                                </span>
                            </div>
                            <div className="flex flex-col min-w-[100px]">
                                <span className="text-[10px] font-bold text-emerald-600 uppercase">Método</span>
                                <span className="text-sm font-bold text-emerald-700 capitalize">
                                    {payment.metodoAbono || payment.metodoPago || "N/A"}
                                </span>
                            </div>
                        </>
                    )}

                    <div className="flex flex-col min-w-[150px]">
                        <span className="text-[10px] font-bold text-cyan-600 uppercase">Alumno</span>
                        <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-gray-900">{payment.nombreAlumno}</span>
                            {payment.activo === false ? (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-rose-100 text-rose-700 border border-rose-200">BAJA</span>
                            ) : (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-700 border border-emerald-200">ACTIVO</span>
                            )}
                        </div>
                    </div>

                    <div className="flex flex-col min-w-[130px]">
                        <span className="text-[10px] font-bold text-cyan-600 uppercase">Curso</span>
                        <span className="text-sm font-bold text-gray-600 truncate max-w-[280px]" title={payment.nombreCurso}>
                            {payment.nombreCurso}
                        </span>
                    </div>

                    <div className="flex flex-col">
                        <span className="text-[10px] font-bold text-gray-400 uppercase">Total</span>
                        <span className="text-sm font-bold">${formatearMonto(totalGlobalMonto)}</span>
                    </div>

                    {!isPaid && (
                        <>
                            <div className="flex flex-col">
                                <span className="text-[10px] font-bold text-emerald-500 uppercase">Abonado</span>
                                <span className="text-sm font-bold text-emerald-600">${formatearMonto(totalGlobalPagado)}</span>
                            </div>
                            <div className="flex flex-col">
                                <span className="text-[10px] font-bold text-red-400 uppercase">Adeudo Real</span>
                                <span className="text-sm font-bold text-red-500">${formatearMonto(totalGlobalAdeudo)}</span>
                            </div>
                        </>
                    )}
                </div>

                <div className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase border ${isPaid ? "bg-emerald-100 text-emerald-700 border-emerald-200" :
                    esProgramado ? "bg-sky-50 text-sky-700 border-sky-200" :
                        "bg-amber-50 text-amber-600 border-amber-100"
                    }`}>
                    {payment.status}
                </div>
            </div>

            {saldoDisponible > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold uppercase tracking-wide text-amber-800">
                            Crédito disponible sin aplicar
                        </span>
                        <span className="text-sm font-black text-amber-900">
                            ${formatearMonto(saldoDisponible)}
                        </span>
                    </div>
                    <div className="mt-2 space-y-1">
                        {movimientosConCredito.map((movimiento: any) => (
                            <div key={movimiento.abonoId} className="flex flex-wrap justify-between gap-2 text-[11px] text-amber-800">
                                <span>{movimiento.abonoId} · recibido {formatearFecha(movimiento.fechaAbono)}</span>
                                <div className="flex items-center gap-2">
                                    <span className="font-semibold">${formatearMonto(movimiento.saldoNoAplicado)}</span>
                                    {onApplyCredit && (
                                        <button
                                            type="button"
                                            disabled={aplicandoCreditoId === movimiento.abonoId}
                                            onClick={async () => {
                                                setAplicandoCreditoId(movimiento.abonoId);
                                                try {
                                                    await onApplyCredit(movimiento);
                                                } finally {
                                                    setAplicandoCreditoId(null);
                                                }
                                            }}
                                            className="rounded-md border border-amber-300 bg-white px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100 disabled:cursor-wait disabled:opacity-60"
                                        >
                                            {aplicandoCreditoId === movimiento.abonoId ? "Aplicando..." : "Aplicar a mensualidades"}
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                    <p className="mt-2 text-[10px] text-amber-700">
                        Este importe ya fue registrado como ingreso; permanece disponible y no se suma nuevamente a la cobranza.
                    </p>
                </div>
            )}

            {mesesAMostrar.length > 0 && (
                <div className="border-t border-gray-100 pt-3">
                    <p className="text-[10px] font-bold text-gray-500 uppercase mb-3">
                        {vista === 'registro' ? "Historial de pagos" : (vista === 'proximos' ? "Proyección de meses futuros" : "Meses pendientes")}
                    </p>

                    <div className="max-h-[260px] overflow-y-auto pr-2 custom-scrollbar">
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 pb-2">
                            {mesesAMostrar.map((mes: any) => {
                                const esPagado = mes.status === "Pagado";
                                const indiceReal = periodosRaw.indexOf(mes);
                                const estaBloqueado = indiceReal > primerMesPendienteIndex && primerMesPendienteIndex !== -1;

                                // ✅ CORRECCIÓN: Forzar el monto correcto si el mes está pagado y el monto es mayor que el pagado
                                let montoMostrar = mes.monto;
                                if (esPagado && mes.pagado > 0 && mes.pagado < mes.monto) {
                                    montoMostrar = mes.pagado;
                                }

                                return (
                                    <div key={mes.clave} className={`flex flex-col justify-between rounded-lg border px-4 py-3 text-xs ${esPagado ? 'border-emerald-100 bg-emerald-50/30' : 'border-gray-100 bg-gray-50'}`}>
                                        <div>
                                            <div className="flex justify-between items-start">
                                                <div className="font-bold text-gray-900 capitalize text-sm">{mes.nombreMes}</div>
                                                <div className="flex items-center gap-1">
                                                    {mes.abonosAplicados?.map((abono: any) => (
                                                        <React.Fragment key={abono.abonoId}>
                                                            <button
                                                                onClick={() => handleEditarAbono(abono)}
                                                                className="text-purple-600 hover:text-purple-800 transition-colors p-1"
                                                                title={`Editar movimiento ${abono.abonoId}: recibido ${formatearMonto(abono.montoAbono)}; aplicado aquí ${formatearMonto(abono.montoAplicadoPeriodo)}`}
                                                            >
                                                                ✏️
                                                            </button>
                                                            {onAnularAbono && (
                                                                <button
                                                                    onClick={() => onAnularAbono(abono)}
                                                                    className="text-red-500 hover:text-red-700 transition-colors p-1"
                                                                    title={`Anular movimiento ${abono.abonoId}; se recalcularán todos los periodos que cubre`}
                                                                >
                                                                    ✕
                                                                </button>
                                                            )}
                                                        </React.Fragment>
                                                    ))}
                                                    {mes.pagado > 0 && onPrintReceipt && (
                                                        <button
                                                            onClick={() => onPrintReceipt(mes)}
                                                            className="text-emerald-600 bg-emerald-100 hover:bg-emerald-200 px-2 py-1 rounded-md transition-colors font-bold text-[10px]"
                                                            title="Imprimir comprobante"
                                                        >
                                                            🖨️ {mes.status === "Pagado" ? "RECIBO MES" : "RECIBO PARCIAL"}
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="text-gray-500 mt-1">Vence: {formatearFecha(mes.vencimiento)}</div>
                                            {Number(mes.descuentoAplicado) > 0 && (
                                                <div className="mt-1 text-[10px] text-amber-700">
                                                    Descuento aplicado: {Number(mes.descuentoAplicado)}%
                                                    <span className="ml-1 text-gray-500">
                                                        · Original ${formatearMonto(mes.montoOriginal ?? mes.monto)}
                                                    </span>
                                                </div>
                                            )}

                                            <div className="mt-2 flex justify-between items-end border-t pt-2 font-medium">
                                                <div className="flex flex-col">
                                                    <span>${formatearMonto(mes.pagado)} / ${formatearMonto(montoMostrar)}</span>
                                                    {mes.pagado > 0 && (mes.metodoAbono || mes.metodoPago) && (
                                                        <span className="text-[9px] font-bold text-gray-400 uppercase mt-0.5">
                                                            💳 {mes.metodoAbono || mes.metodoPago}
                                                        </span>
                                                    )}
                                                    {mes.abonosAplicados?.map((abono: any) => (
                                                        <span key={abono.abonoId} className="text-[9px] text-gray-500 mt-0.5">
                                                            {abono.abonoId}: aplicado {formatearMonto(abono.montoAplicadoPeriodo)} de {formatearMonto(abono.montoAbono)} recibido ({formatearFecha(abono.fechaAbono)})
                                                        </span>
                                                    ))}
                                                </div>
                                                <span className={esPagado ? "text-emerald-600" : "text-amber-600"}>{mes.status}</span>
                                            </div>
                                        </div>

                                        {!esPagado && (
                                            <button
                                                onClick={() => {
                                                    if (!estaBloqueado) {
                                                        onRegisterPayment({
                                                            ...mes,
                                                            pagoId: mes.pagoId
                                                        });
                                                    }
                                                }}
                                                disabled={estaBloqueado}
                                                className={`mt-3 w-full rounded-md py-2 text-[10px] font-black uppercase tracking-widest transition-all ${estaBloqueado
                                                    ? "bg-gray-200 text-gray-400 cursor-not-allowed"
                                                    : "bg-yellow-400 text-yellow-950 hover:bg-yellow-500 shadow-sm"
                                                    }`}
                                            >
                                                {estaBloqueado ? "Paga mes anterior" : `Abonar a ${mes.nombreMes.split(' ')[0]}`}
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}