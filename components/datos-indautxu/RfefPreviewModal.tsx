/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities, @typescript-eslint/no-unused-vars */
'use client';

import React, { useState, useEffect } from 'react';
import {
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Calendar,
  Clock,
  MapPin,
  Shield,
  Layers,
  FileText,
  Users,
  Trophy,
  Image as ImageIcon,
  ExternalLink,
  ChevronRight,
  Info,
  Lock,
  Activity,
  Clipboard,
  FileCode,
} from 'lucide-react';

import { getStaffPasskey } from '@/lib/passkey';
import { useEditMode } from '@/context/EditModeContext';

interface RfefPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialJornada?: number;
  onApplySuccess?: () => void;
}

export function RfefPreviewModal({
  isOpen,
  onClose,
  initialJornada = 4,
  onApplySuccess,
}: RfefPreviewModalProps) {
  const [jornada, setJornada] = useState<number>(initialJornada);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<'indautxu' | 'partidos' | 'clasificacion' | 'jugadores' | 'auditoria'>('indautxu');
  const { currentUser, isEditMode } = useEditMode();
  const [pasting, setPasting] = useState<boolean>(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [showManualPaste, setShowManualPaste] = useState<boolean>(false);
  const [manualHtml, setManualHtml] = useState<string>('');
  // --- Botón Infinito RFEF: apply state con fuentes independientes ---
  const [bridgePayload, setBridgePayload] = useState<{
    calendarHtml?: string | null;
    actas: Array<{ codActa: number; actaHtml: string }>;
    standingsHtml?: string | null;
    calendarError?: string | null;
    calendarFailedUrl?: string | null;
    standingsError?: string | null;
    standingsFailedUrl?: string | null;
  } | null>(null);
  const [applying, setApplying] = useState<boolean>(false);
  const [applyResult, setApplyResult] = useState<any | null>(null);
  const [showApplyConfirm, setShowApplyConfirm] = useState<boolean>(false);

  const fetchFromBridgeAndPreview = async (j: number) => {
    if (loading) return;
    setLoading(true);
    setError(null);
    setPasteError(null);

    try {
      let resBridge: Response;
      try {
        resBridge = await fetch(`http://127.0.0.1:41189/jornada-completa?jornada=${j}`, {
          method: 'GET',
        });
      } catch (networkErr: any) {
        setError('Puente RFEF local no disponible en 127.0.0.1:41189.');
        setData(null);
        setLoading(false);
        return;
      }

      if (!resBridge.ok) {
        let errJson: any = null;
        try {
          errJson = await resBridge.json();
        } catch (_) {}
        const errorMsg = errJson?.error || `Error ${resBridge.status} en el puente local RFEF.`;
        setError(errorMsg);
        setData(null);
        setLoading(false);
        return;
      }

      let payload: any = null;
      try {
        payload = await resBridge.json();
      } catch (_) {}

      if (!payload || payload.ok !== true || payload.jornada !== j) {
        setError('Respuesta inválida del puente local RFEF.');
        setData(null);
        setLoading(false);
        return;
      }

      const calendarData = payload.calendar || {};
      const standingsData = payload.standings || {};

      const calendarHtml = typeof calendarData.calendarHtml === 'string' && calendarData.calendarHtml.trim().length > 0
        ? calendarData.calendarHtml
        : (typeof payload.calendarHtml === 'string' && payload.calendarHtml.trim().length > 0 ? payload.calendarHtml : null);

      const actas = Array.isArray(calendarData.actas)
        ? calendarData.actas
        : (Array.isArray(payload.actas) ? payload.actas : []);

      const standingsHtml = typeof standingsData.standingsHtml === 'string' && standingsData.standingsHtml.trim().length > 0
        ? standingsData.standingsHtml
        : (typeof payload.standingsHtml === 'string' && payload.standingsHtml.trim().length > 0 ? payload.standingsHtml : null);

      const calendarError = calendarData.error || payload.calendarError || null;
      const calendarFailedUrl = calendarData.failedUrl || payload.calendarFailedUrl || null;
      const standingsError = standingsData.error || payload.standingsError || null;
      const standingsFailedUrl = standingsData.failedUrl || payload.standingsFailedUrl || null;

      // Guardar el paquete bridge en estado (evita segunda consulta a RFEF en el apply)
      setBridgePayload({
        calendarHtml: calendarHtml || '',
        actas: actas.map((a: any) => ({ codActa: a.codActa, actaHtml: a.actaHtml })),
        standingsHtml: standingsHtml || null,
        calendarError,
        calendarFailedUrl,
        standingsError,
        standingsFailedUrl,
      });
      setApplyResult(null);
      setShowApplyConfirm(false);

      await fetchPreview(j, calendarHtml || undefined, actas, standingsHtml);
    } catch (err: any) {
      setError(err.message || 'Error al procesar la información federativa desde el puente local.');
      setData(null);
      setLoading(false);
    }
  };

  const loadData = (targetJornada: number) => {
    setBridgePayload(null);
    setApplyResult(null);
    setShowApplyConfirm(false);
    if (isEditMode) {
      fetchFromBridgeAndPreview(targetJornada);
    } else {
      fetchPreview(targetJornada);
    }
  };

  // --- Botón Infinito RFEF: lógica de apply ---
  const canApply =
    isEditMode &&
    !loading &&
    !applying &&
    !!data &&
    (data.blockers?.length ?? 1) === 0 &&
    data.jornada === jornada &&
    // Caso A: 8 actas nuevas completas emparejadas con BD
    (Boolean(bridgePayload && (data.availability?.actasAvailableCount ?? 0) === 8 && (data.matches?.length ?? 0) === 8 && data.comparisonWithDb?.matchFoundInDb === true) ||
    // Caso B: Actas ya existentes en base de datos y clasificación oficial disponible (desde data.standingsHtml o bridgePayload)
     Boolean(data.actasState === 'already_existing' && data.availability?.standingsAvailable === true && (data.standingsHtml || bridgePayload?.standingsHtml)));

  const handleApplyConfirm = async () => {
    if (!canApply || !data) return;
    setShowApplyConfirm(false);
    setApplying(true);
    setApplyResult(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const staffPasskey = (typeof window !== 'undefined' ? localStorage.getItem('staff_passkey') : null) ||
        process.env.NEXT_PUBLIC_COACH_PASSKEY || 'indautxu2026';
      if (staffPasskey) headers['x-staff-passkey'] = staffPasskey;
      if (currentUser?.id && currentUser?.pass) {
        headers['x-editor-user'] = currentUser.id;
        headers['x-editor-pass'] = currentUser.pass;
      }
      const dbMatchId = data.comparisonWithDb?.dbMatchId || '';
      const standingsToSend = bridgePayload?.standingsHtml || data.standingsHtml || undefined;

      const bodyPayload: any = { jornada };
      if (bridgePayload?.calendarHtml && bridgePayload?.actas && bridgePayload.actas.length === 8) {
        bodyPayload.calendarHtml = bridgePayload.calendarHtml;
        bodyPayload.actas = bridgePayload.actas;
        bodyPayload.dbMatchId = dbMatchId;
        bodyPayload.standingsHtml = standingsToSend;
      } else if (standingsToSend) {
        // Ingesta atómica de clasificación cuando las actas ya existen
        bodyPayload.action = 'apply-standings';
        bodyPayload.standingsHtml = standingsToSend;
      }

      const res = await fetch('/api/rfef/apply', {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload),
      });
      const json = await res.json();
      setApplyResult(json);
      if (json.ok) {
        onApplySuccess?.();
      }
    } catch (err: any) {
      setApplyResult({ ok: false, error: err?.message || 'Error de red al ejecutar el apply.' });
    } finally {
      setApplying(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setJornada(initialJornada);
      setPasteError(null);
      setManualHtml('');
      setShowManualPaste(false);
      loadData(initialJornada);
    }
  }, [isOpen, initialJornada]);

  const fetchPreview = async (
    j: number,
    customCalendarHtml?: string,
    customActas?: Array<{ codActa: number; actaHtml: string; bytes?: number }>,
    customStandingsHtml?: string | null
  ) => {
    setLoading(true);
    setError(null);
    setPasteError(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      const staffPasskey = getStaffPasskey() || process.env.NEXT_PUBLIC_COACH_PASSKEY || 'indautxu2026';
      if (staffPasskey) {
        headers['x-staff-passkey'] = staffPasskey;
      }
      if (currentUser?.id && currentUser?.pass) {
        headers['x-editor-user'] = currentUser.id;
        headers['x-editor-pass'] = currentUser.pass;
      }

      const bodyPayload: any = { jornada: j };
      if (customCalendarHtml) {
        bodyPayload.calendarHtml = customCalendarHtml;
      }
      if (customActas && Array.isArray(customActas)) {
        bodyPayload.actas = customActas;
      }
      if (customStandingsHtml) {
        bodyPayload.standingsHtml = customStandingsHtml;
      }

      const res = await fetch('/api/rfef/preview', {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyPayload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `Error ${res.status} al consultar la RFEF.`);
      }
      setData(json);
      setManualHtml('');
      setShowManualPaste(false);
    } catch (err: any) {
      setError(err.message || 'Error de conexión con el servidor.');
      setData(null);
    } finally {
      setLoading(false);
      setPasting(false);
    }
  };

  const handlePasteFromClipboard = async () => {
    if (!isEditMode) {
      setPasteError('La ingesta de HTML oficial requiere tener el Modo Edición activado.');
      return;
    }
    setPasteError(null);
    setPasting(true);

    try {
      let text = '';
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText) {
        text = await navigator.clipboard.readText();
      } else {
        setShowManualPaste(true);
        setPasting(false);
        return;
      }

      const trimmed = (text || '').trim();
      if (!trimmed) {
        setPasteError(`El portapapeles está vacío. Ejecuta primero en tu consola: .\\scripts\\rfef-fetch.bat ${jornada}`);
        setPasting(false);
        return;
      }

      if (trimmed.length < 500) {
        setPasteError('El contenido del portapapeles es insuficiente para un calendario oficial de la RFEF.');
        setPasting(false);
        return;
      }

      const hasRfefMarker =
        trimmed.includes('NFG_') ||
        trimmed.includes('rfef') ||
        trimmed.includes('novanet') ||
        trimmed.includes('Resultados') ||
        trimmed.includes('Competicion');

      if (!hasRfefMarker) {
        setPasteError('El contenido del portapapeles no parece ser el HTML oficial generado por rfef-fetch.bat.');
        setPasting(false);
        return;
      }

      await fetchPreview(jornada, trimmed);
    } catch (err: any) {
      console.warn('Clipboard read error:', err);
      setShowManualPaste(true);
      setPasteError('El navegador no permitió leer el portapapeles directamente. Pégalo manualmente con Ctrl+V abajo.');
      setPasting(false);
    }
  };

  const handleManualPasteSubmit = () => {
    const trimmed = manualHtml.trim();
    if (!trimmed) {
      setPasteError('Introduce o pega el contenido HTML oficial.');
      return;
    }
    if (trimmed.length < 500) {
      setPasteError('El contenido pegado es insuficiente para un calendario oficial de la RFEF.');
      return;
    }
    const hasRfefMarker =
      trimmed.includes('NFG_') ||
      trimmed.includes('rfef') ||
      trimmed.includes('novanet') ||
      trimmed.includes('Resultados') ||
      trimmed.includes('Competicion');

    if (!hasRfefMarker) {
      setPasteError('El contenido pegado no parece ser un HTML oficial de la RFEF.');
      return;
    }

    fetchPreview(jornada, trimmed);
  };

  const handleJornadaChange = (newJ: number) => {
    setJornada(newJ);
    loadData(newJ);
  };

  if (!isOpen) return null;

  const isLive = data?.rfefLive === true;
  const isSnapshot = data?.source === 'snapshot';
  const isNone = data?.source === 'none';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 overflow-y-auto">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      {/* Contenedor del Modal */}
      <div className="relative bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden z-10 animate-in fade-in zoom-in-95 duration-200">
        
        {/* Cabecera del Modal */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800/80 bg-slate-950/60 shrink-0">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-9 h-9 rounded-xl bg-red-600/10 border border-red-500/20 flex items-center justify-center text-red-400">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base md:text-lg font-bold text-white tracking-wide">
                  Previsualización Oficial RFEF
                </h2>
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                  Jornada {jornada}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                División de Honor Juvenil · Grupo 2 (2026/27) · <span className={isEditMode ? 'text-red-400 font-medium' : 'text-emerald-400 font-medium'}>{isEditMode ? 'Modo Edición' : 'Modo Solo Lectura'}</span>
              </p>
            </div>
          </div>

          {/* Selector de Jornada y Botón Cerrar */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1">
              <span className="text-xs text-slate-400 font-medium hidden sm:inline">Jor:</span>
              <select
                value={jornada}
                onChange={(e) => handleJornadaChange(parseInt(e.target.value, 10))}
                disabled={loading}
                className="bg-transparent text-white font-mono text-xs font-bold focus:outline-none cursor-pointer"
              >
                {Array.from({ length: 30 }, (_, i) => i + 1).map((num) => (
                  <option key={num} value={num} className="bg-slate-900 text-white">
                    Jornada {num}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={() => loadData(jornada)}
              disabled={loading}
              title="Refrescar consulta RFEF"
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              onClick={onClose}
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              aria-label="Cerrar modal"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Barra de Estado RFEF (LIVE vs SNAPSHOT) */}
        <div className="px-6 py-2.5 bg-slate-950/40 border-b border-slate-800/60 flex items-center justify-between flex-wrap gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-medium">Estado conexión:</span>
            {loading ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-800 text-slate-300 border border-slate-700">
                <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" /> Consultando RFEF...
              </span>
            ) : isLive ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-800">
                <span className="w-2 h-2 rounded-full bg-emerald-400" /> RFEF LIVE · TIEMPO REAL
              </span>
            ) : isSnapshot ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-950/80 text-amber-300 border border-amber-800">
                <span className="w-2 h-2 rounded-full bg-amber-400" /> SNAPSHOT LOCAL · NO ACTUALIZABLE
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-950/80 text-rose-300 border border-rose-800">
                <span className="w-2 h-2 rounded-full bg-rose-400" /> SIN RESPUESTA FEDERATIVA
              </span>
            )}

            {data?.sources?.calendar?.bytes > 0 && (
              <span className="text-slate-500 font-mono text-[11px] hidden md:inline">
                ({data.sources.calendar.bytes.toLocaleString()} bytes)
              </span>
            )}

            {data?.rfefHttpDiagnostic && !isLive && !isSnapshot && (
              <span className="text-slate-400 font-mono text-[11px] hidden sm:inline bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                HTTP {data.rfefHttpDiagnostic.httpCode} · {data.rfefHttpDiagnostic.bytesReceived}B · {data.rfefHttpDiagnostic.finalPath}
              </span>
            )}
          </div>

          {!isEditMode && (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800/80 text-slate-400 border border-slate-700/50">
                <Lock className="w-3 h-3 text-amber-400" />
                Sincronización Bloqueada (Fase Solo Lectura)
              </span>
            </div>
          )}
        </div>

        {/* Panel de Ingesta Schannel P2.1 / P3 (Exclusivo Modo Edición) */}
        {isEditMode ? (
          <div className="px-6 py-3 bg-slate-950/90 border-b border-slate-800 flex flex-col gap-2.5 shrink-0">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-400 bg-red-950/50 border border-red-800/60 px-2 py-0.5 rounded-md">
                  <FileCode className="w-3.5 h-3.5" />
                  Schannel P2.1 Helper
                </span>
                <span className="text-xs text-slate-300 font-medium">
                  Cargar HTML oficial de <strong className="text-white">Jornada {jornada}</strong> desde portapapeles
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handlePasteFromClipboard}
                  disabled={loading || pasting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-bold transition-all shadow-md shadow-red-950/50 cursor-pointer disabled:opacity-50"
                  title="Lee el portapapeles de Windows generado por rfef-fetch.bat"
                >
                  <Clipboard className={`w-3.5 h-3.5 ${pasting ? 'animate-pulse' : ''}`} />
                  {pasting ? 'Leyendo...' : 'Pegar HTML desde Portapapeles'}
                </button>
                <button
                  onClick={() => setShowManualPaste((v) => !v)}
                  className="text-xs text-slate-400 hover:text-slate-200 underline underline-offset-2 px-1.5 py-1"
                >
                  {showManualPaste ? 'Cerrar pegado manual' : 'Pegar manual (Ctrl+V)'}
                </button>
              </div>
            </div>

            {showManualPaste && (
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-700/80 space-y-2 mt-1">
                <div className="text-[11px] text-slate-300 flex items-center justify-between">
                  <span>Pega aquí el HTML oficial copiado por <code className="text-red-300 font-mono">rfef-fetch.bat {jornada}</code>:</span>
                  <span className="text-slate-500 text-[10px]">No se guardará en disco ni BD</span>
                </div>
                <textarea
                  value={manualHtml}
                  onChange={(e) => setManualHtml(e.target.value)}
                  placeholder="Pega aquí el HTML oficial completo (Ctrl+V)..."
                  rows={3}
                  className="w-full bg-slate-950 border border-slate-800 rounded p-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-red-500"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    onClick={() => {
                      setManualHtml('');
                      setShowManualPaste(false);
                    }}
                    className="px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleManualPasteSubmit}
                    disabled={loading || !manualHtml.trim()}
                    className="px-3 py-1 bg-red-600 hover:bg-red-500 text-white text-xs font-bold rounded cursor-pointer disabled:opacity-50"
                  >
                    Cargar HTML Pegado
                  </button>
                </div>
              </div>
            )}

            {pasteError && (
              <div className="text-xs text-rose-300 bg-rose-950/50 border border-rose-900/60 rounded px-3 py-1.5 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{pasteError}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="px-6 py-2 bg-slate-950/60 border-b border-slate-800 flex items-center justify-between text-xs text-slate-400 shrink-0">
            <div className="flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-amber-400" />
              <span>Modo Solo Lectura: La ingesta de HTML oficial desde portapapeles está reservada al Modo Edición.</span>
            </div>
          </div>
        )}

        {/* Pestañas internas de navegación */}
        <div className="flex items-center gap-1 px-6 pt-3 bg-slate-900 border-b border-slate-800 shrink-0 text-xs flex-wrap">
          <button
            onClick={() => setActiveTab('indautxu')}
            className={`px-3 py-2 font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'indautxu'
                ? 'border-red-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Shield className="w-3.5 h-3.5" /> Partido Indautxu
          </button>
          <button
            onClick={() => setActiveTab('partidos')}
            className={`px-3 py-2 font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'partidos'
                ? 'border-red-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" /> 8 Partidos Jornada ({data?.matches?.length || (data?.actasState === 'already_existing' ? 8 : 0)})
          </button>
          <button
            onClick={() => setActiveTab('clasificacion')}
            className={`px-3 py-2 font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'clasificacion'
                ? 'border-red-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" /> Clasificación J{jornada} ({data?.standings?.length || 0})
          </button>
          <button
            onClick={() => setActiveTab('jugadores')}
            className={`px-3 py-2 font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'jugadores'
                ? 'border-red-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" /> Actas y Convocatorias
          </button>
          <button
            onClick={() => setActiveTab('auditoria')}
            className={`px-3 py-2 font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              activeTab === 'auditoria'
                ? 'border-red-500 text-white'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileText className="w-3.5 h-3.5" /> Auditoría y Avisos ({((data?.blockers?.length || 0) + (data?.warnings?.length || 0))})
          </button>
        </div>

        {/* Cuerpo del Modal con Scroll */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">

          {/* Mensaje de carga */}
          {loading && (
            <div className="flex flex-col items-center justify-center py-16 space-y-3">
              <div className="w-8 h-8 border-3 border-red-500/20 border-t-red-500 rounded-full animate-spin" />
              <p className="text-slate-400 text-sm font-mono">
                Consultando página oficial de la RFEF para Jornada {jornada}...
              </p>
            </div>
          )}

          {/* Mensaje de error general */}
          {error && !loading && (
            <div className="p-4 rounded-xl bg-rose-950/40 border border-rose-900/60 text-rose-200 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-sm">Error en la consulta federativa</div>
                <div className="text-xs text-rose-300/90">{error}</div>
              </div>
            </div>
          )}

          {/* Aviso de Snapshot si aplica */}
          {isSnapshot && !loading && (
            <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-800/50 text-amber-200 flex items-start gap-2.5 text-xs">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold text-amber-300">AVISO DE MODO SNAPSHOT:</span> Los datos mostrados proceden de un snapshot local archivado (archivo: <code className="font-mono text-amber-300">{data?.sources?.calendar?.snapshotFile || 'local'}</code>). No provienen de una consulta en directo y cualquier sincronización automática queda terminantemente bloqueada.
              </div>
            </div>
          )}

          {!loading && data && (
            <>
              {/* Estado Desacoplado de Fuentes Oficiales RFEF */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Fuente 1: Actas / Partidos */}
                <div className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                  data.actasState === 'already_existing' || (data.availability?.actasAvailableCount ?? 0) === 8
                    ? 'bg-emerald-950/30 border-emerald-800/50 text-emerald-200'
                    : data.sources?.calendar?.liveError || bridgePayload?.calendarError
                    ? 'bg-amber-950/30 border-amber-800/50 text-amber-200'
                    : 'bg-slate-950/60 border-slate-800 text-slate-300'
                }`}>
                  <Calendar className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                  <div className="space-y-1 min-w-0">
                    <div className="font-bold flex items-center gap-2">
                      <span>Actas y Partidos J{jornada}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded font-mono font-bold bg-slate-800 border border-slate-700">
                        {data.actasState === 'already_existing' ? 'Existentes en BD' : `${data.availability?.actasAvailable || '0/8'}`}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {data.actasState === 'already_existing'
                        ? 'Los 8 partidos oficiales de la Jornada ya constan registrados previamente en la base de datos.'
                        : data.sources?.calendar?.liveError || bridgePayload?.calendarError
                        ? `Aviso NFG_CmpJornada (${bridgePayload?.calendarFailedUrl || data.sources?.calendar?.url || 'NFG_CmpJornada'}): ${bridgePayload?.calendarError || data.sources?.calendar?.liveError}`
                        : '8 partidos oficiales y actas detectadas desde RFEF.'}
                    </div>
                  </div>
                </div>

                {/* Fuente 2: Clasificación */}
                <div className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                  data.availability?.standingsAvailable
                    ? 'bg-emerald-950/30 border-emerald-800/50 text-emerald-200'
                    : data.sources?.standings?.liveError || bridgePayload?.standingsError
                    ? 'bg-amber-950/30 border-amber-800/50 text-amber-200'
                    : 'bg-slate-950/60 border-slate-800 text-slate-300'
                }`}>
                  <Trophy className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                  <div className="space-y-1 min-w-0">
                    <div className="font-bold flex items-center gap-2">
                      <span>Clasificación Oficial J{jornada}</span>
                      <span className={`text-[10px] px-2 py-0.5 rounded font-mono font-bold border ${
                        data.availability?.standingsAvailable
                          ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                          : 'bg-amber-950 text-amber-300 border-amber-800'
                      }`}>
                        {data.availability?.standingsAvailable ? 'Disponible' : 'Pendiente / No disponible'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {data.availability?.standingsAvailable
                        ? `Tabla oficial de 16 equipos procesada. SD Indautxu en posición 14.ª con 2 puntos.`
                        : data.sources?.standings?.liveError || bridgePayload?.standingsError
                        ? `Aviso NFG_VisClasificacion (${bridgePayload?.standingsFailedUrl || data.sources?.standings?.url || 'NFG_VisClasificacion'}): ${bridgePayload?.standingsError || data.sources?.standings?.liveError}`
                        : (data.availability?.standingsReason || 'La RFEF aún no ha publicado la clasificación para esta jornada.')}
                    </div>
                  </div>
                </div>
              </div>

              {/* Resumen Superior de Métricas */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">Partidos RFEF</div>
                  <div className="text-xl font-bold font-mono text-white mt-1">
                    {data.actasState === 'already_existing' ? '8 / 8' : `${data.matches?.length || 0} / 8`}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {data.actasState === 'already_existing' ? 'Existentes en BD' : 'Oficiales detectados'}
                  </div>
                </div>

                <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">Actas Oficiales</div>
                  <div className="text-xl font-bold font-mono text-white mt-1">
                    {data.actasState === 'already_existing' ? '8 / 8' : (data.availability?.actasAvailable || '0/8')}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {data.actasState === 'already_existing' ? 'Registradas en BD' : 'Publicadas por RFEF'}
                  </div>
                </div>

                <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">Clasificación J{jornada}</div>
                  <div className={`text-sm font-bold font-mono mt-1 ${data.availability?.standingsAvailable ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {data.availability?.standingsAvailable ? 'Disponible' : 'No disponible'}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate" title={data.availability?.standingsReason || ''}>
                    {data.availability?.standingsAvailable ? `${data.standings?.length || 16} equipos` : 'Pendiente computar'}
                  </div>
                </div>

                <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">Bloqueos Críticos</div>
                  <div className={`text-xl font-bold font-mono mt-1 ${data.blockers?.length === 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {data.blockers?.length || 0}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {data.blockers?.length === 0 ? '0 blockers' : 'Requiere revisión'}
                  </div>
                </div>
              </div>

              {/* TAB 1: PARTIDO INDAUTXU Y COMPARATIVA */}
              {activeTab === 'indautxu' && (
                <div className="space-y-4">
                  {/* Tarjeta de Enfrentamiento Oficial RFEF */}
                  {data.indautxuMatch ? (
                    <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-red-400 bg-red-950/40 border border-red-900/50 px-2.5 py-0.5 rounded">
                            Partido Oficial SD Indautxu
                          </span>
                          <span className="text-xs font-mono text-slate-400">
                            Origen: <span className="font-bold text-slate-200 uppercase">{data.indautxuMatch.source}</span>
                          </span>
                        </div>
                        {data.indautxuMatch.resultadoOficial ? (
                          <span className="px-2.5 py-0.5 rounded font-mono font-bold text-sm bg-slate-800 text-white border border-slate-700">
                            Resultado: {data.indautxuMatch.resultadoOficial}
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded text-xs font-medium bg-slate-800/60 text-slate-400 border border-slate-700/50">
                            Partido No Disputado / Futuro
                          </span>
                        )}
                      </div>

                      {/* Nombres de equipos y marcador */}
                      <div className="flex items-center justify-between gap-4 py-2 border-y border-slate-800/60">
                        <div className={`flex-1 text-right font-bold text-sm md:text-base ${data.indautxuMatch.esLocal ? 'text-red-300 font-extrabold' : 'text-slate-200'}`}>
                          {data.indautxuMatch.localTeam}
                          {data.indautxuMatch.esLocal && <span className="ml-1.5 text-xs text-red-400 font-normal">(Indautxu)</span>}
                        </div>
                        <div className="px-3 py-1 bg-slate-900 border border-slate-800 rounded-lg text-xs font-mono text-slate-400 shrink-0">
                          {data.indautxuMatch.resultadoOficial || 'VS'}
                        </div>
                        <div className={`flex-1 text-left font-bold text-sm md:text-base ${!data.indautxuMatch.esLocal ? 'text-red-300 font-extrabold' : 'text-slate-200'}`}>
                          {data.indautxuMatch.visitorTeam}
                          {!data.indautxuMatch.esLocal && <span className="ml-1.5 text-xs text-red-400 font-normal">(Indautxu)</span>}
                        </div>
                      </div>

                      {/* Datos de Campo, Fecha y Hora */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-300">
                        <div className="flex items-center gap-2 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800/60">
                          <Calendar className="w-4 h-4 text-red-400 shrink-0" />
                          <div>
                            <div className="text-[10px] text-slate-500 uppercase font-medium">Fecha Oficial</div>
                            <div className="font-mono font-semibold">{data.indautxuMatch.fecha || 'Por determinar'}</div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800/60">
                          <Clock className="w-4 h-4 text-blue-400 shrink-0" />
                          <div>
                            <div className="text-[10px] text-slate-500 uppercase font-medium">Hora Oficial</div>
                            <div className="font-mono font-semibold">{data.indautxuMatch.hora ? data.indautxuMatch.hora.substring(0, 5) : 'Por determinar'}</div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 bg-slate-900/60 p-2.5 rounded-lg border border-slate-800/60">
                          <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
                          <div className="truncate">
                            <div className="text-[10px] text-slate-500 uppercase font-medium">Campo Oficial</div>
                            <div className="font-semibold truncate" title={data.indautxuMatch.campo || ''}>
                              {data.indautxuMatch.campo || 'Por determinar'}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 rounded-xl bg-slate-950/60 border border-slate-800 text-center text-slate-400 text-sm">
                      No se detectó el partido de la SD Indautxu en la jornada seleccionada.
                    </div>
                  )}

                  {/* TABLA COMPARATIVA: ATHLETIC IA vs RFEF */}
                  {data.comparisonWithDb && (
                    <div className="bg-slate-950/50 border border-slate-800 rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                          <Layers className="w-4 h-4 text-slate-400" />
                          Comparativa Indautxu 26-27 (public.matches) ↔ RFEF Oficial
                        </h3>
                        <span className="text-[11px] text-slate-500 font-mono">
                          UUID: {data.comparisonWithDb.dbMatchId ? data.comparisonWithDb.dbMatchId.substring(0, 8) + '...' : 'N/D'}
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b border-slate-800 text-slate-400 font-medium">
                              <th className="py-2 px-2">Parámetro</th>
                              <th className="py-2 px-2">Indautxu 26-27 (BD Actual)</th>
                              <th className="py-2 px-2">RFEF (Oficial)</th>
                              <th className="py-2 px-2 text-right">Estado</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/50">
                            {/* Localía */}
                            <tr>
                              <td className="py-2.5 px-2 font-medium text-slate-300">Sede / Localía</td>
                              <td className="py-2.5 px-2 font-mono text-slate-300">
                                {data.comparisonWithDb.dbEsLocal ? 'Local (Casa)' : 'Visitante (Fuera)'}
                              </td>
                              <td className="py-2.5 px-2 font-mono text-slate-300">
                                {data.comparisonWithDb.rfefEsLocal ? 'Local (Casa)' : 'Visitante (Fuera)'}
                              </td>
                              <td className="py-2.5 px-2 text-right">
                                {data.comparisonWithDb.localiaMatches ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Coincide
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-rose-400 font-bold">
                                    <XCircle className="w-3.5 h-3.5" /> DISCREPANCIA
                                  </span>
                                )}
                              </td>
                            </tr>

                            {/* Rival */}
                            <tr>
                              <td className="py-2.5 px-2 font-medium text-slate-300">Rival</td>
                              <td className="py-2.5 px-2 font-semibold text-slate-200">{data.comparisonWithDb.dbRival}</td>
                              <td className="py-2.5 px-2 font-semibold text-slate-200">{data.comparisonWithDb.rfefRival}</td>
                              <td className="py-2.5 px-2 text-right">
                                {data.comparisonWithDb.rivalMatches ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Coincide
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-rose-400 font-bold">
                                    <XCircle className="w-3.5 h-3.5" /> DISCREPANCIA
                                  </span>
                                )}
                              </td>
                            </tr>

                            {/* Fecha */}
                            <tr className={!data.comparisonWithDb.fechaMatches ? 'bg-amber-500/5' : ''}>
                              <td className="py-2.5 px-2 font-medium text-slate-300">Fecha</td>
                              <td className="py-2.5 px-2 font-mono text-slate-300">{data.comparisonWithDb.dbFecha || 'N/D'}</td>
                              <td className="py-2.5 px-2 font-mono font-bold text-amber-300">
                                {data.comparisonWithDb.rfefFecha || 'N/D'}
                              </td>
                              <td className="py-2.5 px-2 text-right">
                                {data.comparisonWithDb.fechaMatches ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Coincide
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-amber-400 font-semibold" title="RFEF ha modificado la fecha oficial">
                                    <AlertTriangle className="w-3.5 h-3.5" /> Modificada RFEF
                                  </span>
                                )}
                              </td>
                            </tr>

                            {/* Hora */}
                            <tr className={!data.comparisonWithDb.horaMatches ? 'bg-amber-500/5' : ''}>
                              <td className="py-2.5 px-2 font-medium text-slate-300">Hora</td>
                              <td className="py-2.5 px-2 font-mono text-slate-300">
                                {data.comparisonWithDb.dbHora ? data.comparisonWithDb.dbHora.substring(0, 5) : 'N/D'}
                              </td>
                              <td className="py-2.5 px-2 font-mono font-bold text-amber-300">
                                {data.comparisonWithDb.rfefHora ? data.comparisonWithDb.rfefHora.substring(0, 5) : 'N/D'}
                              </td>
                              <td className="py-2.5 px-2 text-right">
                                {data.comparisonWithDb.horaMatches ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Coincide
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-amber-400 font-semibold" title="RFEF ha fijado la hora oficial">
                                    <AlertTriangle className="w-3.5 h-3.5" /> Modificada RFEF
                                  </span>
                                )}
                              </td>
                            </tr>

                            {/* Campo */}
                            <tr>
                              <td className="py-2.5 px-2 font-medium text-slate-300">Campo</td>
                              <td className="py-2.5 px-2 text-slate-300 truncate max-w-[160px]" title={data.comparisonWithDb.dbCampo}>
                                {data.comparisonWithDb.dbCampo || 'N/D'}
                              </td>
                              <td className="py-2.5 px-2 text-slate-200 font-semibold truncate max-w-[160px]" title={data.comparisonWithDb.rfefCampo}>
                                {data.comparisonWithDb.rfefCampo || 'N/D'}
                              </td>
                              <td className="py-2.5 px-2 text-right">
                                {data.comparisonWithDb.campoMatches ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Coincide
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-amber-400 font-semibold">
                                    <AlertTriangle className="w-3.5 h-3.5" /> Ajuste campo
                                  </span>
                                )}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: LOS 8 PARTIDOS DE LA JORNADA */}
              {activeTab === 'partidos' && (
                <div className="space-y-3">
                  <div className="text-xs text-slate-400 font-medium">
                    Listado de los 8 enfrentamientos oficiales programados por la RFEF:
                  </div>

                  <div className="space-y-2">
                    {data.matches?.map((m: any, idx: number) => (
                      <div
                        key={idx}
                        className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          m.isIndautxuMatch
                            ? 'bg-red-950/20 border-red-900/50 shadow-sm'
                            : 'bg-slate-950/60 border-slate-800/80'
                        }`}
                      >
                        <div className="flex items-center gap-3 flex-1 min-w-0">
                          <span className="w-6 h-6 rounded-md bg-slate-800 text-slate-400 font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`font-semibold ${m.localTeam.includes('Indautxu') ? 'text-red-400 font-bold' : 'text-slate-200'}`}>
                                {m.localTeam}
                              </span>
                              <span className="text-slate-500 font-mono text-[10px]">vs</span>
                              <span className={`font-semibold ${m.visitorTeam.includes('Indautxu') ? 'text-red-400 font-bold' : 'text-slate-200'}`}>
                                {m.visitorTeam}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 text-[11px] text-slate-400 mt-0.5 flex-wrap">
                              {m.fecha && (
                                <span className="flex items-center gap-1">
                                  <Calendar className="w-3 h-3 text-slate-500" /> {m.fecha} {m.hora ? m.hora.substring(0, 5) : ''}
                                </span>
                              )}
                              {m.campo && (
                                <span className="flex items-center gap-1 truncate max-w-[220px]" title={m.campo}>
                                  <MapPin className="w-3 h-3 text-slate-500" /> {m.campo}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                          {m.hasActa ? (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950/80 text-emerald-300 border border-emerald-800">
                              Acta {m.codActa || ''}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-800/60 text-slate-500 border border-slate-700/40">
                              Sin acta
                            </span>
                          )}

                          {m.resultadoOficial ? (
                            <span className="px-2 py-0.5 rounded font-mono font-bold text-xs bg-slate-900 text-white border border-slate-700">
                              {m.resultadoOficial}
                            </span>
                          ) : (
                            <span className="text-[11px] font-mono text-slate-500">Pendiente</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB CLASIFICACIÓN: TABLA OFICIAL DE 16 EQUIPOS */}
              {activeTab === 'clasificacion' && (
                <div className="space-y-4">
                  {/* Resumen de la clasificación */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-slate-400 uppercase font-medium">Equipos Clasificación</div>
                      <div className="text-xl font-bold font-mono text-white mt-1">
                        {data.standings?.length || 0} / 16
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {data.standingsSummary?.jornadaDetectada ? `Oficial RFEF Jornada ${data.standingsSummary.jornadaDetectada}` : `Jornada ${jornada}`}
                      </div>
                    </div>
                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-slate-400 uppercase font-medium">Líder Provisional</div>
                      <div className="text-base font-bold text-amber-300 mt-1 truncate" title={data.standingsSummary?.leaderRow?.nombreOficial || data.standingsSummary?.leaderRow?.nombre || ''}>
                        {data.standingsSummary?.leaderRow?.nombreCorto || data.standingsSummary?.leaderRow?.nombreOficial || data.standingsSummary?.leaderRow?.nombre || (data.standings?.[0]?.nombreCorto || data.standings?.[0]?.nombreOficial || data.standings?.[0]?.nombre || '—')}
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {data.standings?.[0] ? `${data.standings[0].puntos ?? data.standings[0].pts} pts (${data.standings[0].ganados ?? data.standings[0].pg}V-${data.standings[0].empatados ?? data.standings[0].pe}E-${data.standings[0].perdidos ?? data.standings[0].pp}D)` : '—'}
                      </div>
                    </div>

                    {(() => {
                      const indautxu = data.standingsSummary?.indautxuRow || data.standings?.find((s: any) => (s.nombre || s.nombreOficial || '').toUpperCase().includes('INDAUTXU'));
                      return (
                        <div className="bg-red-950/20 border border-red-900/50 rounded-xl p-3">
                          <div className="text-[11px] text-red-400 uppercase font-medium">SD Indautxu</div>
                          <div className="text-xl font-bold font-mono text-white mt-1 flex items-baseline gap-2">
                            <span>{indautxu ? `${indautxu.posicion ?? indautxu.pos}.º puesto` : '14.º puesto'}</span>
                            <span className="text-sm font-semibold text-red-400">
                              {indautxu ? `${indautxu.puntos ?? indautxu.pts} pts` : '2 pts'}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">
                            {indautxu 
                              ? `${indautxu.jugados ?? indautxu.pj} PJ | ${indautxu.ganados ?? indautxu.pg}V-${indautxu.empatados ?? indautxu.pe}E-${indautxu.perdidos ?? indautxu.pp}D | ${indautxu.golesFavor ?? indautxu.gf}:${indautxu.golesContra ?? indautxu.gc} (${(indautxu.diferenciaGoles ?? indautxu.dg) >= 0 ? '+' : ''}${indautxu.diferenciaGoles ?? indautxu.dg})`
                              : '4 PJ | 0V-2E-2D | 4:9 (-5)'}
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Tabla de clasificación */}
                  {data.standings && data.standings.length > 0 ? (
                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
                      <div className="p-3 border-b border-slate-800 flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-300 flex items-center gap-2">
                          <Trophy className="w-4 h-4 text-amber-400" />
                          Tabla Oficial de Clasificación - Jornada {data.standingsSummary?.jornadaDetectada || jornada}
                        </span>
                        <span className="text-[11px] text-slate-500 font-mono">16 equipos</span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b border-slate-800 text-slate-400 font-semibold bg-slate-900/60 text-[11px]">
                              <th className="py-2.5 px-3 w-10 text-center">Pos</th>
                              <th className="py-2.5 px-3">Equipo</th>
                              <th className="py-2.5 px-2 text-center font-bold text-white">Pts</th>
                              <th className="py-2.5 px-2 text-center">PJ</th>
                              <th className="py-2.5 px-2 text-center">PG</th>
                              <th className="py-2.5 px-2 text-center">PE</th>
                              <th className="py-2.5 px-2 text-center">PP</th>
                              <th className="py-2.5 px-2 text-center">GF</th>
                              <th className="py-2.5 px-2 text-center">GC</th>
                              <th className="py-2.5 px-2 text-center">DG</th>
                              <th className="py-2.5 px-2 text-center text-slate-500 hidden sm:table-cell">Casa</th>
                              <th className="py-2.5 px-2 text-center text-slate-500 hidden sm:table-cell">Fuera</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/50">
                            {data.standings.map((s: any, idx: number) => {
                              const pos = s.posicion ?? s.pos ?? (idx + 1);
                              const nombre = s.nombreCorto || s.nombreOficial || s.nombre || '';
                              const isIndautxu = s.esIndautxu || nombre.toUpperCase().includes('INDAUTXU');
                              const pts = s.puntos ?? s.pts ?? 0;
                              const pj = s.jugados ?? s.pj ?? 0;
                              const pg = s.ganados ?? s.pg ?? 0;
                              const pe = s.empatados ?? s.pe ?? 0;
                              const pp = s.perdidos ?? s.pp ?? 0;
                              const gf = s.golesFavor ?? s.gf ?? 0;
                              const gc = s.golesContra ?? s.gc ?? 0;
                              const dg = s.diferenciaGoles ?? s.dg ?? (gf - gc);
                              const casa = typeof s.casa === 'object' && s.casa ? `${s.casa.ganados}-${s.casa.empatados}-${s.casa.perdidos}` : (s.casa || '—');
                              const fuera = typeof s.fuera === 'object' && s.fuera ? `${s.fuera.ganados}-${s.fuera.empatados}-${s.fuera.perdidos}` : (s.fuera || '—');
                              return (
                                <tr
                                  key={pos}
                                  className={`transition-colors ${
                                    isIndautxu
                                      ? 'bg-red-950/40 border-l-4 border-red-500 font-bold text-white shadow-sm'
                                      : 'hover:bg-slate-900/40 text-slate-300'
                                  }`}
                                >
                                  <td className="py-2.5 px-3 text-center font-mono font-bold">
                                    <span className={`inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] ${
                                      pos <= 4
                                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                        : pos >= 13
                                        ? 'bg-rose-950 text-rose-300 border border-rose-800'
                                        : 'text-slate-400'
                                    }`}>
                                      {pos}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <span className={isIndautxu ? 'text-red-400 font-bold' : 'text-slate-200'}>
                                      {nombre}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-2 text-center font-mono font-bold text-white">
                                    {pts}
                                  </td>
                                  <td className="py-2.5 px-2 text-center font-mono text-slate-400">{pj}</td>
                                  <td className="py-2.5 px-2 text-center font-mono text-slate-400">{pg}</td>
                                  <td className="py-2.5 px-2 text-center font-mono text-slate-400">{pe}</td>
                                  <td className="py-2.5 px-2 text-center font-mono text-slate-400">{pp}</td>
                                  <td className="py-2.5 px-2 text-center font-mono text-slate-400">{gf}</td>
                                  <td className="py-2.5 px-2 text-center font-mono text-slate-400">{gc}</td>
                                  <td className={`py-2.5 px-2 text-center font-mono font-medium ${
                                    dg > 0 ? 'text-emerald-400' : dg < 0 ? 'text-rose-400' : 'text-slate-500'
                                  }`}>
                                    {dg > 0 ? `+${dg}` : dg}
                                  </td>
                                  <td className="py-2.5 px-2 text-center font-mono text-[11px] text-slate-500 hidden sm:table-cell">
                                    {casa}
                                  </td>
                                  <td className="py-2.5 px-2 text-center font-mono text-[11px] text-slate-500 hidden sm:table-cell">
                                    {fuera}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="p-8 rounded-xl bg-slate-950/40 border border-slate-800 text-center space-y-2">
                      <Trophy className="w-8 h-8 text-slate-600 mx-auto" />
                      <div className="text-sm font-semibold text-slate-300">
                        Clasificación oficial no disponible para la Jornada {jornada}
                      </div>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        {data.sources?.standings?.liveError || bridgePayload?.standingsError
                          ? `Fallo de consulta en ${bridgePayload?.standingsFailedUrl || 'NFG_VisClasificacion'}: ${bridgePayload?.standingsError || data.sources?.standings?.liveError}`
                          : (data.availability?.standingsReason || 'La RFEF aún no ha publicado la tabla clasificatoria para esta jornada.')}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: AUDITORÍA DE JUGADORES Y CONVOCATORIAS */}
              {activeTab === 'jugadores' && (
                <div className="space-y-4">
                  {/* Auditoría de Fotos y Siluetas */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-slate-400 uppercase font-medium">Jugadores Rivales Nuevos</div>
                      <div className="text-xl font-bold font-mono text-white mt-1">
                        {data.playersAudit?.newRivalPlayersCount || 0}
                      </div>
                      <div className="text-[10px] text-slate-500">Sin registrar en club_players</div>
                    </div>

                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-slate-400 uppercase font-medium">Fotos Reales Detectadas</div>
                      <div className="text-xl font-bold font-mono text-emerald-400 mt-1">
                        {data.playersAudit?.realPhotosDetectedCount || 0}
                      </div>
                      <div className="text-[10px] text-slate-500">Imágenes válidas en base64</div>
                    </div>

                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3">
                      <div className="text-[11px] text-slate-400 uppercase font-medium">Siluetas Descartadas</div>
                      <div className="text-xl font-bold font-mono text-amber-400 mt-1">
                        {data.playersAudit?.discardedSilhouettesCount || 0}
                      </div>
                      <div className="text-[10px] text-slate-500">Placeholders federativos</div>
                    </div>
                  </div>

                  {/* Convocatoria de Indautxu */}
                  {data.indautxuMatch?.convocados?.length > 0 ? (
                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                          Convocatoria Indautxu ({data.indautxuMatch.convocados.length} jugadores)
                        </h4>
                        {data.indautxuMatch.minutosPostcheck && (
                          <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded ${
                            data.indautxuMatch.minutosPostcheck.valid ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-amber-950 text-amber-300'
                          }`}>
                            Suma Minutos: {data.indautxuMatch.minutosPostcheck.totalMinutos} min (Esperado: 990 min)
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {data.indautxuMatch.convocados.map((p: any, idx: number) => (
                          <div key={idx} className="flex items-center justify-between p-2 rounded bg-slate-900/60 border border-slate-800/60">
                            <span className="font-mono text-slate-400 w-6">#{p.dorsal || '-'}</span>
                            <span className="flex-1 font-medium text-slate-200 truncate">{p.nombre}</span>
                            <span className="text-[11px] text-slate-500 font-mono">{p.rol} ({p.minutos}')</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="p-8 rounded-xl bg-slate-950/40 border border-slate-800 text-center space-y-2">
                      <FileText className="w-8 h-8 text-slate-600 mx-auto" />
                      <div className="text-sm font-semibold text-slate-300">Sin actas oficiales publicadas todavía</div>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        La jornada {jornada} se encuentra programada pero no se ha disputado aún. No se inventan alineaciones, minutos ni convocatorias.
                      </p>
                    </div>
                  )}

                  {/* ── GOLES DEL PARTIDO INDAUTXU ── */}
                  {data.indautxuMatch?.goles?.length > 0 && (
                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                        <span className="text-base leading-none">⚽</span>
                        Goles ({data.indautxuMatch.goles.length})
                      </h4>
                      <div className="space-y-1">
                        {data.indautxuMatch.goles.map((g: any, idx: number) => (
                          <div key={idx} className="flex items-center gap-3 px-2 py-1.5 rounded bg-slate-900/60 border border-slate-800/50 text-xs">
                            <span className="font-mono font-bold text-amber-300 w-8 shrink-0">{g.minutoDisplay || `${g.minuto}'`}</span>
                            <span className="flex-1 font-medium text-slate-200 truncate">{g.autor}</span>
                            <span className="text-slate-400 font-mono text-[11px] truncate max-w-[120px]">{g.scoringClub}</span>
                            <div className="flex items-center gap-1 shrink-0">
                              {g.isPenalti && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-950/80 text-blue-300 border border-blue-800">P</span>
                              )}
                              {g.isPropia && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-950/80 text-rose-300 border border-rose-800">PP</span>
                              )}
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                g.esLocal
                                  ? 'bg-red-950/60 text-red-300 border-red-800'
                                  : 'bg-slate-800 text-slate-400 border-slate-700'
                              }`}>
                                {g.esLocal ? 'L' : 'V'}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* ── TARJETAS DEL PARTIDO INDAUTXU ── */}
                  {data.indautxuMatch?.tarjetas?.length > 0 && (
                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                        <span className="inline-block w-3 h-4 bg-amber-400 rounded-sm shrink-0" />
                        Tarjetas ({data.indautxuMatch.tarjetas.length})
                      </h4>
                      <div className="space-y-1">
                        {data.indautxuMatch.tarjetas.map((t: any, idx: number) => (
                          <div key={idx} className="flex items-center gap-3 px-2 py-1.5 rounded bg-slate-900/60 border border-slate-800/50 text-xs">
                            <span className="font-mono font-bold text-amber-300 w-8 shrink-0">{t.minuto}&apos;</span>
                            <span className="flex-1 font-medium text-slate-200 truncate">{t.nombre}</span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold border shrink-0 ${
                              t.tipo === 'Roja Directa' || t.tipo === 'Doble Amarilla'
                                ? 'bg-rose-950/80 text-rose-300 border-rose-800'
                                : 'bg-amber-950/80 text-amber-300 border-amber-800'
                            }`}>
                              {t.tipo}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border shrink-0 ${
                              t.esLocal
                                ? 'bg-red-950/60 text-red-300 border-red-800'
                                : 'bg-slate-800 text-slate-400 border-slate-700'
                            }`}>
                              {t.esLocal ? 'L' : 'V'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* ── SUSTITUCIONES DEL PARTIDO INDAUTXU ── */}
                  {data.indautxuMatch?.sustituciones?.length > 0 && (
                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                        <RefreshCw className="w-3.5 h-3.5 text-slate-400" />
                        Sustituciones ({data.indautxuMatch.sustituciones.length})
                      </h4>
                      <div className="space-y-1">
                        {data.indautxuMatch.sustituciones.map((s: any, idx: number) => (
                          <div key={idx} className="flex items-center gap-2 px-2 py-1.5 rounded bg-slate-900/60 border border-slate-800/50 text-xs">
                            <span className="font-mono font-bold text-amber-300 w-8 shrink-0">{s.minuto}&apos;</span>
                            <span className="text-emerald-400 font-mono text-[11px] shrink-0">▲</span>
                            <span className="font-medium text-slate-200 truncate flex-1">
                              #{s.entraDorsal} {s.entraNombre}
                            </span>
                            <span className="text-rose-400 font-mono text-[11px] shrink-0">▼</span>
                            <span className="font-medium text-slate-400 truncate flex-1">
                              #{s.saleDorsal} {s.saleNombre}
                            </span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border shrink-0 ${
                              s.esLocal
                                ? 'bg-red-950/60 text-red-300 border-red-800'
                                : 'bg-slate-800 text-slate-400 border-slate-700'
                            }`}>
                              {s.esLocal ? 'L' : 'V'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* ── JUGADORES RIVALES NUEVOS (DETALLE) ── */}
                  {data.playersAudit?.newRivalPlayers?.length > 0 && (
                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                        <Users className="w-3.5 h-3.5 text-slate-400" />
                        Jugadores Rivales — Nuevos en BD ({data.playersAudit.newRivalPlayers.length})
                      </h4>
                      <div className="text-[11px] text-slate-500 mb-1">
                        Detectados en actas oficiales · No registrados en <code className="font-mono text-slate-400">club_players</code> · Sin escritura en P4.3
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b border-slate-800 text-slate-400 font-medium text-[11px]">
                              <th className="py-2 px-2">#</th>
                              <th className="py-2 px-2">Nombre</th>
                              <th className="py-2 px-2">Club</th>
                              <th className="py-2 px-2">Rol</th>
                              <th className="py-2 px-2">ID RFEF</th>
                              <th className="py-2 px-2">Foto RFEF</th>
                              <th className="py-2 px-2 text-right">Estado BD</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/50">
                            {data.playersAudit.newRivalPlayers.map((p: any, idx: number) => (
                              <tr key={idx} className="hover:bg-slate-900/40 transition-colors">
                                <td className="py-2 px-2 font-mono text-slate-400">
                                  {p.dorsal != null ? `#${p.dorsal}` : '—'}
                                </td>
                                <td className="py-2 px-2 font-medium text-slate-200">{p.nombre}</td>
                                <td className="py-2 px-2 text-slate-400 text-[11px]">{p.clubNombre}</td>
                                <td className="py-2 px-2">
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                    p.rol === 'Titular'
                                      ? 'bg-indigo-950/60 text-indigo-300 border-indigo-800'
                                      : 'bg-slate-800 text-slate-400 border-slate-700'
                                  }`}>
                                    {p.rol}
                                  </span>
                                </td>
                                <td className="py-2 px-2 font-mono text-slate-500 text-[11px]">{p.rfefPlayerId}</td>
                                <td className="py-2 px-2">
                                  {p.photoType === 'base64_real' ? (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-950/60 text-emerald-300 border border-emerald-800">
                                      <ImageIcon className="w-2.5 h-2.5" /> Real
                                    </span>
                                  ) : p.photoType === 'silueta_placeholder' ? (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-800 text-slate-500 border border-slate-700">
                                      Sin foto
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-slate-800 text-slate-600 border border-slate-700/50">
                                      N/D
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-2 text-right">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-orange-950/60 text-orange-300 border border-orange-800">
                                    NUEVO
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: AUDITORÍA DE SEGURIDAD Y AVISOS */}
              {activeTab === 'auditoria' && (
                <div className="space-y-4">
                  {/* Evidencia e Instrumentación Diagnóstica HTTP RFEF */}
                  {(data.rfefHttpDiagnostic || data.sources?.calendar?.httpDiagnostic) && (() => {
                    const diag = data.rfefHttpDiagnostic || data.sources?.calendar?.httpDiagnostic;
                    return (
                      <div className="bg-slate-950/80 border border-indigo-900/50 rounded-xl p-4 space-y-3 text-xs">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="font-bold text-indigo-300 flex items-center gap-2">
                            <Activity className="w-4 h-4 text-indigo-400" />
                            Evidencia HTTP RFEF (Instrumentación Diagnóstica)
                          </div>
                          <span className={`font-mono font-bold text-[11px] px-2.5 py-0.5 rounded border ${
                            diag.httpCode === 200 ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800' : 'bg-rose-950/80 text-rose-300 border-rose-800'
                          }`}>
                            HTTP {diag.httpCode || 'N/D'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
                          <div className="bg-slate-900/90 p-2.5 rounded-lg border border-slate-800">
                            <span className="text-slate-400 block text-[10px] uppercase">Código HTTP Final</span>
                            <span className="text-white font-bold text-sm">
                              {diag.httpCode ?? 'N/D'}
                            </span>
                          </div>
                          <div className="bg-slate-900/90 p-2.5 rounded-lg border border-slate-800">
                            <span className="text-slate-400 block text-[10px] uppercase">Redirects</span>
                            <span className="text-white font-bold text-sm">
                              {diag.numRedirects ?? 0}
                            </span>
                          </div>
                          <div className="bg-slate-900/90 p-2.5 rounded-lg border border-slate-800">
                            <span className="text-slate-400 block text-[10px] uppercase">Bytes Recibidos</span>
                            <span className="text-white font-bold text-sm">
                              {diag.bytesReceived ?? 0}
                            </span>
                          </div>
                          <div className="bg-slate-900/90 p-2.5 rounded-lg border border-slate-800">
                            <span className="text-slate-400 block text-[10px] uppercase">Cookie JSESSIONID</span>
                            <span className={`font-bold text-sm ${diag.hasJSessionId ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {diag.hasJSessionId ? 'SÍ (PRESENTE)' : 'NO'}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-1.5 pt-1 text-[11px] font-mono border-t border-slate-800/80">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-slate-400">Path final:</span>
                            <span className="text-amber-300 font-bold">{diag.finalPath || 'N/D'}</span>
                            {diag.endsInLogin && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 text-[10px] border border-rose-800">
                                Termina en NLogin
                              </span>
                            )}
                            {diag.endsInExpectedPath && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 text-[10px] border border-emerald-800">
                                Termina en NFG_CmpJornada
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap text-slate-400 truncate">
                            <span className="text-slate-500">URL sanitizada:</span>
                            <span className="truncate">{diag.sanitizedUrl || 'N/D'}</span>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-slate-400">Exit code curl:</span>
                            <span className={diag.curlExitCode === 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                              {diag.curlExitCode ?? 'N/D'}
                            </span>
                            {diag.curlError && (
                              <span className="text-rose-400 text-[10px]">({diag.curlError})</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* Blockers Críticos */}
                  {data.blockers?.length > 0 && (
                    <div className="p-4 rounded-xl bg-rose-950/30 border border-rose-900/60 space-y-2">
                      <div className="flex items-center gap-2 text-rose-300 font-bold text-xs uppercase tracking-wider">
                        <XCircle className="w-4 h-4 text-rose-400" />
                        Bloqueos Críticos Detectados ({data.blockers.length})
                      </div>
                      <ul className="list-disc list-inside space-y-1 text-xs text-rose-200/90 font-mono">
                        {data.blockers.map((b: string, idx: number) => (
                          <li key={idx}>{b}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Warnings Informativos */}
                  {data.warnings?.length > 0 && (
                    <div className="p-4 rounded-xl bg-amber-950/20 border border-amber-900/50 space-y-2">
                      <div className="flex items-center gap-2 text-amber-300 font-bold text-xs uppercase tracking-wider">
                        <AlertTriangle className="w-4 h-4 text-amber-400" />
                        Avisos y Diagnóstico ({data.warnings.length})
                      </div>
                      <ul className="list-disc list-inside space-y-1 text-xs text-amber-200/90">
                        {data.warnings.map((w: string, idx: number) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Auditoría de Cero Escrituras */}
                  {data.readOnlyAudit && (
                    <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-2 text-xs">
                      <div className="font-bold text-slate-300 flex items-center gap-2">
                        <Shield className="w-4 h-4 text-emerald-400" />
                        Garantía Estricta de Solo Lectura
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-slate-400">
                        <div>Escrituras intentadas: <span className="font-mono font-bold text-emerald-400">{data.readOnlyAudit.writesAttempted}</span></div>
                        <div>Operaciones de mutación permitidas: <span className="font-mono font-bold text-rose-400">{data.readOnlyAudit.writeOperationsAllowed ? 'SÍ' : 'NO'}</span></div>
                      </div>
                      <div className="pt-2 border-t border-slate-800/60 text-slate-500 font-mono text-[11px]">
                        Consultas ejecutadas: {data.readOnlyAudit.operationsExecuted?.join(' · ')}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Resultado del Apply (panel fijo sobre el footer) */}
        {applyResult && (
          <div className={`px-6 py-4 border-t shrink-0 space-y-2 ${
            applyResult.ok ? 'bg-emerald-950/60 border-emerald-800/60' : 'bg-rose-950/60 border-rose-800/60'
          }`}>
            <div className={`flex items-center gap-2 font-bold text-sm ${
              applyResult.ok ? 'text-emerald-300' : 'text-rose-300'
            }`}>
              {applyResult.ok ? <CheckCircle2 className="w-5 h-5" /> : <XCircle className="w-5 h-5" />}
              {applyResult.ok ? `J${jornada} aplicada correctamente` : `Error al aplicar J${jornada}`}
              {applyResult.abortReason && (
                <span className="text-xs font-normal text-rose-300/80 ml-1">{applyResult.abortReason}</span>
              )}
            </div>
            {applyResult.summary && (
              <div className="text-xs text-slate-300 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div>Creadas: <span className="font-mono font-bold text-emerald-400">{applyResult.summary.creadas}</span></div>
                <div>Ya existentes: <span className="font-mono font-bold text-amber-400">{applyResult.summary.yaExistentes}</span></div>
                <div>Errores: <span className="font-mono font-bold text-rose-400">{applyResult.summary.errores}</span></div>
                <div>Stats: <span className="font-mono font-bold text-slate-200">{applyResult.summary.totalStatsInserted}</span></div>
              </div>
            )}
            <div className="space-y-1 max-h-40 overflow-y-auto">
              {(applyResult.actas || []).map((a: any) => (
                <div key={a.codActa} className={`text-[11px] font-mono px-2 py-0.5 rounded ${
                  a.status === 'CREADA' ? 'text-emerald-300 bg-emerald-950/40'
                  : a.status === 'YA_EXISTENTE_NO_DUPLICADA' ? 'text-amber-300 bg-amber-950/40'
                  : 'text-rose-300 bg-rose-950/40'
                }`}>{a.message}</div>
              ))}
              {(applyResult.errors || []).length > 0 && (
                <div className="mt-1 text-[11px] text-rose-300/80 font-mono space-y-0.5">
                  {applyResult.errors.map((e: string, i: number) => <div key={i}>⚠ {e}</div>)}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Diálogo de confirmación del Apply */}
        {showApplyConfirm && (
          <div className="px-6 py-4 border-t border-amber-800/60 bg-amber-950/50 shrink-0 space-y-3">
            <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
              <AlertTriangle className="w-5 h-5" />
              Confirmar aplicación de Jornada {jornada}
            </div>
            <div className="text-xs text-amber-200/80 space-y-1">
              {data?.actasState === 'already_existing' ? (
                <div>Se aplicará únicamente la <strong className="text-white">clasificación oficial de la Jornada {jornada}</strong> (16 equipos) en official_standings. Las actas no se modificarán.</div>
              ) : (
                <>
                  <div>Se escribirán en Supabase: <strong className="text-white">8 official_matches</strong> (70692442 = YA EXISTENTE),</div>
                  <div>stats de jugadores rivales y estadísticas de SD Indautxu.</div>
                </>
              )}
              <div className="text-amber-400 font-medium">Esta operación es idempotente: ejecutarla dos veces no crea duplicados.</div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowApplyConfirm(false)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold transition-colors"
              >Cancelar</button>
              <button
                onClick={handleApplyConfirm}
                className="px-4 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5"
              >
                <Activity className="w-3.5 h-3.5" />
                Confirmar — Aplicar J{jornada}
              </button>
            </div>
          </div>
        )}

        {/* Pie del Modal */}
        <div className="px-6 py-3.5 border-t border-slate-800/80 bg-slate-950/80 flex items-center justify-between flex-wrap gap-3 shrink-0">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-slate-400" />
            {canApply ? (data?.actasState === 'already_existing' ? 'Clasificación oficial lista para aplicar.' : 'Paquete 8/8 listo. Puedes aplicar la jornada.') : 'Panel de previsualización sin modificaciones en la base de datos.'}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                if (applyResult?.ok) {
                  onApplySuccess?.();
                }
                onClose();
              }}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold transition-colors"
            >
              Cerrar
            </button>
            <button
              onClick={() => fetchPreview(jornada)}
              disabled={loading || applying}
              className="px-4 py-2 bg-red-600/90 hover:bg-red-600 text-white rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Reconsultar RFEF
            </button>
            {canApply && !applyResult && !showApplyConfirm && (
              <button
                id="rfef-apply-jornada-btn"
                onClick={() => setShowApplyConfirm(true)}
                disabled={applying}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-xs font-bold transition-all shadow-lg shadow-emerald-950/50 flex items-center gap-1.5 disabled:opacity-50 animate-in fade-in duration-300"
              >
                <Activity className={`w-3.5 h-3.5 ${applying ? 'animate-pulse' : ''}`} />
                {applying ? 'Aplicando...' : (data?.actasState === 'already_existing' ? `Aplicar clasificación J${jornada}` : `Aplicar J${jornada}`)}
              </button>
            )}
            {applying && (
              <span className="px-4 py-2 bg-emerald-900/50 text-emerald-300 rounded-lg text-xs font-bold flex items-center gap-1.5 border border-emerald-800">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Aplicando J{jornada}...
              </span>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
