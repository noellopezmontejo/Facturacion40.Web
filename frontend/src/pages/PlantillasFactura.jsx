import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    FileSpreadsheet,
    Upload,
    Download,
    Save,
    Plus,
    Trash2,
    Copy,
    Eye,
    Send,
    ArrowRight,
    Search,
    X,
    CheckCircle2,
    AlertTriangle,
    FolderOpen,
    UserPlus,
    Package,
    FileText,
    Mail
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import api from '../api/axios';
import { openPdfViewer } from '../utils/pdfViewer';
import { ReceptorModal } from '../components/ReceptorModal';

const UNIDADES_SAT_COMUNES = [
    { clave: 'E48', nombre: 'Unidad de servicio' },
    { clave: 'H87', nombre: 'Pieza' },
    { clave: 'ACT', nombre: 'Actividad' },
    { clave: 'KGM', nombre: 'Kilogramo' },
    { clave: 'LTR', nombre: 'Litro' },
    { clave: 'XBX', nombre: 'Caja' },
    { clave: 'MTR', nombre: 'Metro' },
    { clave: 'HUR', nombre: 'Hora' },
    { clave: 'DAY', nombre: 'Día' },
    { clave: 'MON', nombre: 'Mes' },
    { clave: 'XPK', nombre: 'Paquete' },
    { clave: 'XUN', nombre: 'Unidad' }
];

const crearFilaVacia = () => ({
    _uid: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    concepto_id: null,
    clave_prod_serv: '84111506',
    clave_unidad: 'E48',
    unidad: 'Servicio',
    no_identificacion: '',
    descripcion: '',
    cantidad: 1,
    valor_unitario: '',
    descuento: 0,
    es_objeto_imp: '02',
    tasa_iva: 0.16,
    tipo_factor_iva: 'Tasa',
    retencion_isr: false,
    retencion_isr_tasa: 0.10,
    retencion_iva: false,
    cuenta_predial: ''
});

const getIvaOptionValue = (row) => {
    if (row.es_objeto_imp === '01') return '0';
    if (row.tipo_factor_iva === 'Exento') return 'Exento';
    const tasa = parseFloat(row.tasa_iva);
    if (Math.abs(tasa - 0.08) < 0.001) return '0.08';
    if (Math.abs(tasa - 0) < 0.001) return '0';
    return '0.16';
};

const validateRow = (row) => {
    const errs = [];
    const cps = String(row.clave_prod_serv || '').replace(/\D/g, '');
    if (cps.length !== 8) errs.push('ClaveProdServ debe tener 8 dígitos');
    const cu = String(row.clave_unidad || '').trim();
    if (cu.length < 2 || cu.length > 5) errs.push('ClaveUnidad inválida');
    if (!String(row.descripcion || '').trim()) errs.push('Falta descripción');
    if (!(parseFloat(row.cantidad) > 0)) errs.push('Cantidad > 0');
    if (row.valor_unitario === '' || isNaN(parseFloat(row.valor_unitario)) || parseFloat(row.valor_unitario) < 0) {
        errs.push('Precio inválido');
    }
    return errs;
};

const round2 = (num) => Math.round((parseFloat(num) || 0) * 100) / 100;

const getLocalDateTimeValue = () => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export const PlantillasFactura = () => {
    const { activeEmisor } = useAuth();
    const { showToast } = useToast();
    const navigate = useNavigate();
    const fileInputRef = useRef(null);

    // Catálogos y datos del servidor
    const [plantillas, setPlantillas] = useState([]);
    const [loadingPlantillas, setLoadingPlantillas] = useState(false);
    const [searchPlantilla, setSearchPlantilla] = useState('');

    const [receptores, setReceptores] = useState([]);
    const [conceptosCat, setConceptosCat] = useState([]);
    const [usosCfdiOpt, setUsosCfdiOpt] = useState([]);
    const [formasPagoOpt, setFormasPagoOpt] = useState([]);
    const [metodosPagoOpt, setMetodosPagoOpt] = useState([]);
    const [series, setSeries] = useState([]);
    const [creditosDisponibles, setCreditosDisponibles] = useState({ creditos: 0, loading: true });
    const [totalAnualEmisor, setTotalAnualEmisor] = useState(0);

    // Estado de la plantilla activa en edición
    const [activePlantillaId, setActivePlantillaId] = useState(null);
    const [nombrePlantilla, setNombrePlantilla] = useState('');
    const [descripcionPlantilla, setDescripcionPlantilla] = useState('');
    const [selectedReceptorId, setSelectedReceptorId] = useState('');
    const [facturaData, setFacturaData] = useState({
        tipo_documento_id: 1,
        serie: 'A',
        uso_cfdi: 'G03',
        forma_pago: '03',
        metodo_pago: 'PUE',
        moneda: 'MXN',
        tipo_cambio: '1',
        fecha: getLocalDateTimeValue()
    });
    const [preciosIncluyenIva, setPreciosIncluyenIva] = useState(false);
    const [enviarCorreoAuto, setEnviarCorreoAuto] = useState(true);
    const [correoDestinoAuto, setCorreoDestinoAuto] = useState('');
    const [partidas, setPartidas] = useState([crearFilaVacia()]);

    // Estados de UI / modales / importación
    const [isDragging, setIsDragging] = useState(false);
    const [isImporting, setIsImporting] = useState(false);
    const [importWarnings, setImportWarnings] = useState([]);
    const [isSavingPlantilla, setIsSavingPlantilla] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [emittedDocument, setEmittedDocument] = useState(null);

    const [showReceptorModal, setShowReceptorModal] = useState(false);
    const [showCatalogoModal, setShowCatalogoModal] = useState(false);
    const [catalogoSearch, setCatalogoSearch] = useState('');
    const [showPlantillasPanel, setShowPlantillasPanel] = useState(false);

    const fetchPlantillas = async () => {
        if (!activeEmisor) return;
        setLoadingPlantillas(true);
        try {
            const res = await api.get(`/plantillas-factura?emisorId=${activeEmisor.id}`);
            setPlantillas(res.data || []);
        } catch (error) {
            console.error('Error cargando plantillas:', error);
            showToast('No se pudieron cargar las plantillas guardadas.', 'error');
        } finally {
            setLoadingPlantillas(false);
        }
    };

    const fetchCatalogs = async () => {
        if (!activeEmisor) return;
        try {
            const [resRec, resConc, resUsos, resFormas, resMetodos, resSeries] = await Promise.allSettled([
                api.get(`/receptores/emisor/${activeEmisor.id}`),
                api.get(`/conceptos/emisor/${activeEmisor.id}`),
                api.get('/catalogos/usos-cfdi'),
                api.get('/catalogos/formas-pago'),
                api.get('/catalogos/metodos-pago'),
                api.get(`/emisores/${activeEmisor.id}/series`)
            ]);

            if (resRec.status === 'fulfilled') setReceptores(resRec.value.data || []);
            if (resConc.status === 'fulfilled') setConceptosCat(resConc.value.data || []);
            if (resUsos.status === 'fulfilled') setUsosCfdiOpt(resUsos.value.data || []);
            if (resFormas.status === 'fulfilled') setFormasPagoOpt(resFormas.value.data || []);
            if (resMetodos.status === 'fulfilled') setMetodosPagoOpt(resMetodos.value.data || []);
            if (resSeries.status === 'fulfilled') {
                const list = resSeries.value.data || [];
                setSeries(list);
                const pred = list.find(s => s.es_predeterminada && (s.tipo_documento_id === 1 || s.tipo_documento_id === null)) || list[0];
                if (pred) {
                    setFacturaData(prev => ({ ...prev, serie: pred.serie }));
                }
            }

            setCreditosDisponibles(prev => ({ ...prev, loading: true }));
            api.get(`/emisores/${activeEmisor.id}/creditos`)
                .then(res => setCreditosDisponibles({ creditos: res.data.creditos || 0, loading: false }))
                .catch(() => setCreditosDisponibles({ creditos: 'Err', loading: false }));

            api.get(`/emisores/${activeEmisor.id}/total-anual`)
                .then(res => setTotalAnualEmisor(res.data.total || 0))
                .catch(() => setTotalAnualEmisor(0));
        } catch (err) {
            console.error('Error cargando catálogos:', err);
        }
    };

    useEffect(() => {
        if (!activeEmisor) return;
        fetchPlantillas();
        fetchCatalogs();
        // Resetear selección al cambiar emisor
        setActivePlantillaId(null);
        setNombrePlantilla('');
        setDescripcionPlantilla('');
        setSelectedReceptorId('');
        setPartidas([crearFilaVacia()]);
        setImportWarnings([]);
        setEmittedDocument(null);
    }, [activeEmisor?.id]);

    // Auto-llenar uso_cfdi y correo al cambiar receptor
    useEffect(() => {
        if (!selectedReceptorId) {
            setCorreoDestinoAuto('');
            return;
        }
        const rec = receptores.find(r => String(r.id) === String(selectedReceptorId));
        if (rec) {
            if (rec.uso_cfdi) {
                setFacturaData(prev => ({ ...prev, uso_cfdi: prev.uso_cfdi || rec.uso_cfdi }));
            }
            setCorreoDestinoAuto(rec.correo || '');
        }
    }, [selectedReceptorId, receptores]);

    // Regla RESICO automática (Persona Física 626 -> Persona Moral)
    const resicoApplies = useMemo(() => {
        if (!activeEmisor || !selectedReceptorId) return false;
        const rec = receptores.find(r => String(r.id) === String(selectedReceptorId));
        if (!rec) return false;
        const isPFResico = activeEmisor.rfc?.length === 13 && activeEmisor.regimen_fiscal === '626';
        const isPMReceptor = rec.rfc?.length === 12;
        if (!isPFResico || !isPMReceptor) return false;
        if (activeEmisor.es_agapes && totalAnualEmisor <= 900000) return false;
        return true;
    }, [activeEmisor, selectedReceptorId, receptores, totalAnualEmisor]);

    // Cálculo de totales en tiempo real (idéntico al motor CFDI 4.0)
    const totales = useMemo(() => {
        let subtotal = 0;
        let descuento = 0;
        let totalTraslados = 0;
        let totalRetenciones = 0;

        partidas.forEach(row => {
            const qty = parseFloat(row.cantidad) || 0;
            const price = parseFloat(row.valor_unitario) || 0;
            const desc = parseFloat(row.descuento) || 0;
            const esObj = row.es_objeto_imp || '02';
            const tasaIva = (esObj === '02' && row.tipo_factor_iva !== 'Exento') ? (parseFloat(row.tasa_iva) || 0) : 0;

            const netPrice = preciosIncluyenIva && tasaIva > 0 ? (price / (1 + tasaIva)) : price;
            const netDesc = preciosIncluyenIva && tasaIva > 0 ? (desc / (1 + tasaIva)) : desc;
            const exactBase = (qty * netPrice) - netDesc;

            subtotal = round2(subtotal + round2(qty * netPrice));
            descuento = round2(descuento + round2(netDesc));

            if (esObj === '02') {
                if (row.tipo_factor_iva !== 'Exento' && tasaIva > 0) {
                    totalTraslados = round2(totalTraslados + round2(exactBase * tasaIva));
                }
                if (resicoApplies) {
                    totalRetenciones = round2(totalRetenciones + round2(exactBase * 0.0125));
                } else if (row.retencion_isr) {
                    totalRetenciones = round2(totalRetenciones + round2(exactBase * (parseFloat(row.retencion_isr_tasa) || 0.10)));
                }
                if (row.retencion_iva) {
                    totalRetenciones = round2(totalRetenciones + round2(exactBase * 0.106667));
                }
            }
        });

        const total = round2(subtotal - descuento + totalTraslados - totalRetenciones);
        return { subtotal, descuento, totalTraslados, totalRetenciones, total };
    }, [partidas, preciosIncluyenIva, resicoApplies]);

    const validationSummary = useMemo(() => {
        let invalidCount = 0;
        const map = {};
        partidas.forEach((p, idx) => {
            const errs = validateRow(p);
            if (errs.length > 0) {
                invalidCount++;
                map[idx] = errs;
            }
        });
        return { invalidCount, map };
    }, [partidas]);

    const seriesDisponibles = useMemo(() => {
        const list = series.filter(s => s.tipo_documento_id === 1 || s.tipo_documento_id === null);
        const dedup = {};
        list.forEach(s => {
            if (!dedup[s.serie] || (dedup[s.serie].tipo_documento_id === null && s.tipo_documento_id !== null)) {
                dedup[s.serie] = s;
            }
        });
        return Object.values(dedup);
    }, [series]);

    // Descargar plantilla oficial Excel o CSV
    const handleDownloadFormato = async (formato) => {
        try {
            const response = await api.get(`/plantillas-factura/formato?formato=${formato}`, {
                responseType: 'blob'
            });
            const ext = formato === 'csv' ? 'csv' : 'xlsx';
            const blobUrl = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = blobUrl;
            link.setAttribute('download', `Plantilla_Conceptos_CFDI40.${ext}`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(blobUrl);
            showToast(`Plantilla .${ext} descargada.`, 'success');
        } catch (error) {
            console.error('Error descargando formato:', error);
            showToast('No se pudo descargar la plantilla.', 'error');
        }
    };

    // Importar archivo Excel/CSV
    const processImportFile = async (file) => {
        if (!file) return;
        const ext = file.name.split('.').pop()?.toLowerCase();
        if (!['xlsx', 'csv'].includes(ext)) {
            showToast('Solo se admiten archivos Excel (.xlsx) o CSV (.csv).', 'error');
            return;
        }

        setIsImporting(true);
        setImportWarnings([]);
        try {
            const formData = new FormData();
            formData.append('archivo', file);
            if (activeEmisor?.id) {
                formData.append('emisor_id', String(activeEmisor.id));
            }

            const res = await api.post('/plantillas-factura/importar', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });

            const imported = (res.data?.partidas || []).map((p, i) => ({
                ...p,
                _uid: `imp_${Date.now()}_${i}`
            }));

            if (imported.length === 0) {
                showToast('El archivo no contenía conceptos válidos.', 'error');
                return;
            }

            setPartidas(imported);
            setImportWarnings(res.data?.errores || []);
            setEmittedDocument(null);

            if (!nombrePlantilla.trim()) {
                const baseName = file.name.replace(/\.(xlsx|csv)$/i, '').replace(/[_-]+/g, ' ').trim();
                setNombrePlantilla(baseName);
            }

            const warnCount = (res.data?.errores || []).length;
            if (warnCount > 0) {
                showToast(`Se cargaron ${imported.length} concepto(s) con ${warnCount} advertencia(s) por revisar.`, 'warning');
            } else {
                showToast(`Se cargaron ${imported.length} concepto(s) desde ${file.name}.`, 'success');
            }
        } catch (error) {
            console.error('Error importando archivo:', error);
            showToast(error.response?.data?.message || 'Error al procesar el archivo.', 'error');
        } finally {
            setIsImporting(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const handleFileChange = (e) => {
        const file = e.target.files?.[0];
        if (file) processImportFile(file);
    };

    const handleDrop = (e) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) processImportFile(file);
    };

    // Cargar una plantilla guardada en el editor
    const handleLoadPlantilla = (plantilla) => {
        setActivePlantillaId(plantilla.id);
        setNombrePlantilla(plantilla.nombre || '');
        setDescripcionPlantilla(plantilla.descripcion || '');
        setSelectedReceptorId(plantilla.receptor_id ? String(plantilla.receptor_id) : '');
        setPreciosIncluyenIva(Boolean(plantilla.precios_incluyen_iva));
        setFacturaData(prev => ({
            ...prev,
            tipo_documento_id: plantilla.tipo_documento_id || 1,
            serie: plantilla.serie || prev.serie || 'A',
            uso_cfdi: plantilla.uso_cfdi || plantilla.Receptor?.uso_cfdi || prev.uso_cfdi || 'G03',
            forma_pago: plantilla.forma_pago || '03',
            metodo_pago: plantilla.metodo_pago || 'PUE',
            moneda: plantilla.moneda || 'MXN',
            fecha: getLocalDateTimeValue()
        }));

        const rows = Array.isArray(plantilla.conceptos) && plantilla.conceptos.length > 0
            ? plantilla.conceptos.map((c, idx) => ({
                ...crearFilaVacia(),
                ...c,
                _uid: `tpl_${plantilla.id}_${idx}_${Date.now()}`
            }))
            : [crearFilaVacia()];

        setPartidas(rows);
        setImportWarnings([]);
        setEmittedDocument(null);
        showToast(`Plantilla "${plantilla.nombre}" cargada (${rows.length} concepto(s)).`, 'success');
    };

    const handleNuevaPlantilla = () => {
        setActivePlantillaId(null);
        setNombrePlantilla('');
        setDescripcionPlantilla('');
        setSelectedReceptorId('');
        setPreciosIncluyenIva(false);
        setPartidas([crearFilaVacia()]);
        setImportWarnings([]);
        setEmittedDocument(null);
    };

    // Guardar o actualizar plantilla en BD
    const handleGuardarPlantilla = async (comoNueva = false) => {
        if (!activeEmisor) return;
        const cleanName = nombrePlantilla.trim();
        if (!cleanName) {
            showToast('Escribe un nombre para guardar la plantilla.', 'error');
            return;
        }
        const filasValidas = partidas.filter(p => String(p.descripcion || '').trim() !== '');
        if (filasValidas.length === 0) {
            showToast('Agrega al menos un concepto con descripción antes de guardar.', 'error');
            return;
        }

        setIsSavingPlantilla(true);
        try {
            const payload = {
                emisor_id: activeEmisor.id,
                nombre: cleanName,
                descripcion: descripcionPlantilla.trim() || null,
                receptor_id: selectedReceptorId ? Number(selectedReceptorId) : null,
                tipo_documento_id: facturaData.tipo_documento_id,
                serie: facturaData.serie,
                uso_cfdi: facturaData.uso_cfdi,
                forma_pago: facturaData.forma_pago,
                metodo_pago: facturaData.metodo_pago,
                moneda: facturaData.moneda,
                precios_incluyen_iva: preciosIncluyenIva,
                conceptos: filasValidas.map(({ _uid, errores, fila_origen, encontrado_en_catalogo, ...rest }) => ({
                    ...rest,
                    cantidad: parseFloat(rest.cantidad) || 1,
                    valor_unitario: parseFloat(rest.valor_unitario) || 0,
                    descuento: parseFloat(rest.descuento) || 0
                }))
            };

            let saved;
            if (activePlantillaId && !comoNueva) {
                const res = await api.put(`/plantillas-factura/${activePlantillaId}`, payload);
                saved = res.data;
                showToast('Plantilla actualizada correctamente.', 'success');
            } else {
                const res = await api.post('/plantillas-factura', payload);
                saved = res.data;
                setActivePlantillaId(saved.id);
                showToast('Plantilla guardada correctamente.', 'success');
            }
            await fetchPlantillas();
        } catch (error) {
            console.error('Error guardando plantilla:', error);
            showToast(error.response?.data?.message || 'Error al guardar la plantilla.', 'error');
        } finally {
            setIsSavingPlantilla(false);
        }
    };

    const handleDuplicarPlantilla = async (plantilla, e) => {
        e.stopPropagation();
        try {
            const payload = {
                emisor_id: activeEmisor.id,
                nombre: `${plantilla.nombre} (Copia)`,
                descripcion: plantilla.descripcion,
                receptor_id: plantilla.receptor_id,
                tipo_documento_id: plantilla.tipo_documento_id,
                serie: plantilla.serie,
                uso_cfdi: plantilla.uso_cfdi,
                forma_pago: plantilla.forma_pago,
                metodo_pago: plantilla.metodo_pago,
                moneda: plantilla.moneda,
                precios_incluyen_iva: plantilla.precios_incluyen_iva,
                conceptos: plantilla.conceptos
            };
            const res = await api.post('/plantillas-factura', payload);
            await fetchPlantillas();
            handleLoadPlantilla(res.data);
            showToast('Plantilla duplicada.', 'success');
        } catch (error) {
            showToast('No se pudo duplicar la plantilla.', 'error');
        }
    };

    const handleEliminarPlantilla = async (plantilla, e) => {
        e.stopPropagation();
        if (!window.confirm(`¿Eliminar la plantilla "${plantilla.nombre}"? Esta acción no afecta facturas ya emitidas.`)) return;
        try {
            await api.delete(`/plantillas-factura/${plantilla.id}`);
            if (activePlantillaId === plantilla.id) {
                handleNuevaPlantilla();
            }
            await fetchPlantillas();
            showToast('Plantilla eliminada.', 'success');
        } catch (error) {
            showToast('No se pudo eliminar la plantilla.', 'error');
        }
    };

    // Edición de filas
    const updateRow = (idx, field, value) => {
        setPartidas(prev => {
            const next = [...prev];
            const updated = { ...next[idx], [field]: value };
            if (field === 'clave_unidad') {
                const match = UNIDADES_SAT_COMUNES.find(u => u.clave === String(value).toUpperCase());
                if (match && (!updated.unidad || UNIDADES_SAT_COMUNES.some(u => u.nombre.toLowerCase() === updated.unidad.toLowerCase()))) {
                    updated.unidad = match.nombre;
                }
            }
            if (field === 'es_objeto_imp' && value === '01') {
                updated.tasa_iva = 0;
                updated.tipo_factor_iva = 'Tasa';
                updated.retencion_isr = false;
                updated.retencion_iva = false;
            }
            next[idx] = updated;
            return next;
        });
    };

    const handleIvaSelectChange = (idx, val) => {
        setPartidas(prev => {
            const next = [...prev];
            if (val === 'Exento') {
                next[idx] = { ...next[idx], tasa_iva: 0, tipo_factor_iva: 'Exento' };
            } else {
                next[idx] = { ...next[idx], tasa_iva: parseFloat(val), tipo_factor_iva: 'Tasa' };
            }
            return next;
        });
    };

    const handleAddRow = () => setPartidas(prev => [...prev, crearFilaVacia()]);

    const handleDuplicateRow = (idx) => {
        setPartidas(prev => {
            const copy = { ...prev[idx], _uid: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}` };
            const next = [...prev];
            next.splice(idx + 1, 0, copy);
            return next;
        });
    };

    const handleRemoveRow = (idx) => {
        setPartidas(prev => prev.length === 1 ? [crearFilaVacia()] : prev.filter((_, i) => i !== idx));
    };

    const handleAddFromCatalogo = (concepto) => {
        const tras = (concepto.Impuestos || []).find(i => i.tipo === 'traslado');
        const tasaIva = tras ? (tras.tipo_factor === 'Exento' ? 0 : parseFloat(tras.tasa_cuota)) : 0.16;
        const tipoFactorIva = tras?.tipo_factor === 'Exento' ? 'Exento' : 'Tasa';

        const nuevaFila = {
            _uid: `cat_${concepto.id}_${Date.now()}`,
            concepto_id: concepto.id,
            clave_prod_serv: concepto.clave_prod_serv || '01010101',
            clave_unidad: concepto.clave_unidad || 'H87',
            unidad: concepto.unidad || 'Pieza',
            no_identificacion: concepto.no_identificacion || '',
            descripcion: concepto.descripcion || '',
            cantidad: 1,
            valor_unitario: parseFloat(concepto.valor_unitario) || 0,
            descuento: parseFloat(concepto.descuento) || 0,
            es_objeto_imp: '02',
            tasa_iva: tasaIva,
            tipo_factor_iva: tipoFactorIva,
            retencion_isr: false,
            retencion_isr_tasa: 0.10,
            retencion_iva: false,
            cuenta_predial: ''
        };

        setPartidas(prev => {
            // Si la única fila actual está vacía, reemplazarla
            if (prev.length === 1 && !String(prev[0].descripcion || '').trim() && !prev[0].valor_unitario) {
                return [nuevaFila];
            }
            return [...prev, nuevaFila];
        });
        setShowCatalogoModal(false);
        setCatalogoSearch('');
    };

    // Construir payload de detalles para /documentos/preview y /documentos/emitir
    const buildDetallesPayload = () => {
        return partidas.map(row => {
            const qty = parseFloat(row.cantidad) || 0;
            const price = parseFloat(row.valor_unitario) || 0;
            const desc = parseFloat(row.descuento) || 0;
            const esObj = row.es_objeto_imp || '02';
            const tasaIva = (esObj === '02' && row.tipo_factor_iva !== 'Exento') ? (parseFloat(row.tasa_iva) || 0) : 0;

            const netPrice = preciosIncluyenIva && tasaIva > 0 ? (price / (1 + tasaIva)) : price;
            const netDesc = preciosIncluyenIva && tasaIva > 0 ? (desc / (1 + tasaIva)) : desc;
            const netImporte = (qty * netPrice) - netDesc;

            return {
                concepto_id: row.concepto_id || null,
                es_plantilla: true,
                clave_prod_serv: String(row.clave_prod_serv || '01010101').replace(/\D/g, '').padStart(8, '0').slice(0, 8),
                clave_sat: String(row.clave_prod_serv || '01010101').replace(/\D/g, '').padStart(8, '0').slice(0, 8),
                clave_unidad: String(row.clave_unidad || 'H87').toUpperCase().slice(0, 5),
                unidad: row.unidad || 'Pieza',
                no_identificacion: row.no_identificacion || '',
                descripcion: String(row.descripcion || '').trim(),
                cantidad: qty,
                valor_unitario: netPrice,
                descuento: netDesc,
                importe: netImporte,
                es_objeto_imp: esObj,
                tasa_iva: tasaIva,
                tipo_factor_iva: row.tipo_factor_iva === 'Exento' ? 'Exento' : 'Tasa',
                cuenta_predial: row.cuenta_predial || '',
                retencion_isr: resicoApplies ? true : Boolean(row.retencion_isr),
                retencion_iva: Boolean(row.retencion_iva),
                retencion_isr_tasa: resicoApplies ? 0.0125 : (parseFloat(row.retencion_isr_tasa) || 0.10)
            };
        });
    };

    const canEmit = () => {
        if (!selectedReceptorId) {
            showToast('Selecciona un Receptor antes de continuar.', 'error');
            return false;
        }
        if (partidas.length === 0) {
            showToast('Agrega al menos un concepto.', 'error');
            return false;
        }
        if (validationSummary.invalidCount > 0) {
            showToast(`Hay ${validationSummary.invalidCount} fila(s) con datos incompletos o inválidos. Revísalas antes de emitir.`, 'error');
            return false;
        }
        return true;
    };

    const handlePreview = async () => {
        if (partidas.length === 0 || validationSummary.invalidCount > 0) {
            showToast('Completa correctamente los conceptos para generar la vista previa.', 'error');
            return;
        }
        setIsSubmitting(true);
        try {
            const payload = {
                emisorId: activeEmisor.id,
                receptorId: selectedReceptorId || null,
                ...facturaData,
                tipo_comprobante: 'I',
                subtotal: totales.subtotal,
                descuento: totales.descuento,
                total_impuestos_trasladados: totales.totalTraslados,
                total_impuestos_retenidos: totales.totalRetenciones,
                total: totales.total,
                ajuste_manual: false,
                detalles: buildDetallesPayload()
            };
            const res = await api.post('/documentos/preview', payload);
            if (res.data?.success) {
                await openPdfViewer(res.data.pdfUrl, 'Vista Previa CFDI desde Plantilla');
                showToast('Vista previa PDF generada.', 'success');
            }
        } catch (error) {
            showToast(error.response?.data?.message || 'Error al generar vista previa.', 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleEmitir = async (soloGuardar = false) => {
        if (!canEmit()) return;
        setIsSubmitting(true);
        try {
            const payload = {
                emisorId: activeEmisor.id,
                receptorId: selectedReceptorId,
                ...facturaData,
                tipo_comprobante: 'I',
                subtotal: totales.subtotal,
                descuento: totales.descuento,
                total_impuestos_trasladados: totales.totalTraslados,
                total_impuestos_retenidos: totales.totalRetenciones,
                total: totales.total,
                ajuste_manual: false,
                soloGuardar,
                detalles: buildDetallesPayload(),
                enviar_correo: enviarCorreoAuto,
                correo_destinatario: correoDestinoAuto.trim()
            };

            const res = await api.post('/documentos/emitir', payload);
            if (soloGuardar) {
                showToast('Factura guardada como borrador en Documentos Emitidos.', 'success');
            } else {
                const correoResp = res.data?.correo;
                if (enviarCorreoAuto && correoDestinoAuto.trim() && correoResp?.success) {
                    showToast(`CFDI timbrado y enviado a ${correoDestinoAuto.trim()}.`, 'success');
                } else {
                    showToast('CFDI timbrado exitosamente.', 'success');
                }
                if (res.data?.documento) {
                    setEmittedDocument(res.data.documento);
                }
            }
            fetchCatalogs();
        } catch (error) {
            console.error('Error emitiendo factura desde plantilla:', error);
            const msg = error.response?.data?.message || 'Error al emitir la factura.';
            const details = error.response?.data?.details;
            showToast(details ? `${msg}: ${Array.isArray(details) ? details.join(', ') : details}` : msg, 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleEnviarANuevaFactura = () => {
        if (partidas.length === 0) {
            showToast('Agrega al menos un concepto para continuar.', 'error');
            return;
        }
        navigate('/facturas/nueva', {
            state: {
                plantillaData: {
                    nombre: nombrePlantilla.trim() || 'Plantilla de conceptos',
                    receptor_id: selectedReceptorId || '',
                    ...facturaData,
                    precios_incluyen_iva: preciosIncluyenIva,
                    conceptos: partidas.map(({ _uid, errores, fila_origen, encontrado_en_catalogo, ...rest }) => rest)
                }
            }
        });
    };

    const handleDownloadXml = async (doc) => {
        try {
            const response = await api.get(`/documentos/${doc.id}/xml`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `${doc.uuid || `CFDI_${doc.id}`}.xml`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch {
            showToast('No se pudo descargar el XML.', 'error');
        }
    };

    const filteredPlantillas = useMemo(() => {
        const q = searchPlantilla.trim().toLowerCase();
        if (!q) return plantillas;
        return plantillas.filter(p =>
            (p.nombre || '').toLowerCase().includes(q) ||
            (p.descripcion || '').toLowerCase().includes(q) ||
            (p.Receptor?.razon_social || '').toLowerCase().includes(q) ||
            (p.Receptor?.rfc || '').toLowerCase().includes(q)
        );
    }, [plantillas, searchPlantilla]);

    const filteredCatalogo = useMemo(() => {
        const q = catalogoSearch.trim().toLowerCase();
        if (!q) return conceptosCat;
        return conceptosCat.filter(c =>
            (c.descripcion || '').toLowerCase().includes(q) ||
            (c.clave_prod_serv || '').toLowerCase().includes(q) ||
            (c.no_identificacion || '').toLowerCase().includes(q)
        );
    }, [conceptosCat, catalogoSearch]);

    if (!activeEmisor) {
        return (
            <div className="p-8 text-center text-slate-500">
                Selecciona un emisor para trabajar con plantillas de facturación.
            </div>
        );
    }

    return (
        <div className="max-w-[1440px] mx-auto pb-12 space-y-5">
            {/* Encabezado */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">Facturar por Plantilla</h1>
                    <p className="text-sm text-slate-500 mt-0.5">
                        Importa conceptos desde Excel o CSV, o reutiliza plantillas guardadas con claves SAT listas para timbrar.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <div className="px-3 py-1.5 bg-slate-100 border border-slate-200 rounded-lg text-xs text-slate-700 font-medium">
                        Timbres:{' '}
                        <span className="font-bold text-slate-900">
                            {creditosDisponibles.loading ? '...' : creditosDisponibles.creditos}
                        </span>
                    </div>

                    <button
                        type="button"
                        onClick={() => handleDownloadFormato('xlsx')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold transition-colors"
                    >
                        <Download className="w-3.5 h-3.5 text-emerald-700" />
                        Plantilla Excel (.xlsx)
                    </button>

                    <button
                        type="button"
                        onClick={() => handleDownloadFormato('csv')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold transition-colors"
                    >
                        <Download className="w-3.5 h-3.5 text-slate-500" />
                        CSV
                    </button>

                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isImporting}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
                    >
                        <Upload className="w-3.5 h-3.5" />
                        {isImporting ? 'Importando...' : 'Cargar Excel / CSV'}
                    </button>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".xlsx,.csv"
                        onChange={handleFileChange}
                        className="hidden"
                    />
                </div>
            </div>

            {/* Banner de Factura Timbrada */}
            {emittedDocument && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-start gap-3">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                            <p className="text-sm font-bold text-emerald-900">
                                Comprobante {emittedDocument.serie}-{emittedDocument.folio} timbrado correctamente
                            </p>
                            <p className="text-xs text-emerald-800 font-mono mt-0.5">
                                UUID: {emittedDocument.uuid}
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {emittedDocument.pdf_url && (
                            <button
                                type="button"
                                onClick={() => openPdfViewer(emittedDocument.pdf_url, `Factura ${emittedDocument.serie}-${emittedDocument.folio}`)}
                                className="px-3 py-1.5 bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                                <Eye className="w-3.5 h-3.5" /> Ver PDF
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => handleDownloadXml(emittedDocument)}
                            className="px-3 py-1.5 bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                            <Download className="w-3.5 h-3.5" /> Descargar XML
                        </button>
                        <button
                            type="button"
                            onClick={() => navigate('/documentos')}
                            className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                            <FileText className="w-3.5 h-3.5" /> Documentos
                        </button>
                    </div>
                </div>
            )}

            {/* Barra horizontal de Plantillas Guardadas (ancho completo, sin comprimir la tabla) */}
            <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
                <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                    <button
                        type="button"
                        onClick={() => setShowPlantillasPanel(prev => !prev)}
                        className="inline-flex items-center gap-2 text-left group"
                    >
                        <FolderOpen className="w-4 h-4 text-slate-600" />
                        <span className="text-sm font-bold text-slate-800 group-hover:text-primary-700 transition-colors">
                            Plantillas Guardadas ({plantillas.length})
                        </span>
                        <span className="text-xs text-slate-400">
                            {showPlantillasPanel ? '▲ Ocultar' : '▼ Ver y cargar'}
                        </span>
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                        {plantillas.length > 0 && (
                            <select
                                value={activePlantillaId || ''}
                                onChange={(e) => {
                                    const id = e.target.value;
                                    if (!id) {
                                        handleNuevaPlantilla();
                                        return;
                                    }
                                    const found = plantillas.find(p => String(p.id) === String(id));
                                    if (found) handleLoadPlantilla(found);
                                }}
                                className="max-w-[260px] px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:border-primary-500"
                            >
                                <option value="">-- Cargar plantilla guardada --</option>
                                {plantillas.map(tpl => (
                                    <option key={tpl.id} value={tpl.id}>
                                        {tpl.nombre} ({Array.isArray(tpl.conceptos) ? tpl.conceptos.length : 0} conceptos)
                                    </option>
                                ))}
                            </select>
                        )}
                        <button
                            type="button"
                            onClick={handleNuevaPlantilla}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-primary-700 bg-primary-50 hover:bg-primary-100 border border-primary-200 rounded-lg transition-colors"
                        >
                            <Plus className="w-3.5 h-3.5" /> Plantilla en blanco
                        </button>
                    </div>
                </div>

                {showPlantillasPanel && (
                    <div className="border-t border-slate-200 p-4 bg-slate-50/50 space-y-3">
                        <div className="relative max-w-sm">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                value={searchPlantilla}
                                onChange={(e) => setSearchPlantilla(e.target.value)}
                                placeholder="Buscar plantilla o cliente..."
                                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-primary-500"
                            />
                        </div>

                        {loadingPlantillas ? (
                            <div className="py-4 text-center text-xs text-slate-400">Cargando plantillas...</div>
                        ) : filteredPlantillas.length === 0 ? (
                            <div className="py-4 text-center text-xs text-slate-500">
                                Sin plantillas guardadas aún. Sube un archivo Excel/CSV o captura conceptos y haz clic en "Guardar Plantilla".
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto">
                                {filteredPlantillas.map(tpl => {
                                    const isActive = activePlantillaId === tpl.id;
                                    const count = Array.isArray(tpl.conceptos) ? tpl.conceptos.length : 0;
                                    return (
                                        <div
                                            key={tpl.id}
                                            onClick={() => {
                                                handleLoadPlantilla(tpl);
                                                setShowPlantillasPanel(false);
                                            }}
                                            className={`p-3 rounded-lg border cursor-pointer transition-colors group bg-white ${
                                                isActive
                                                    ? 'border-primary-500 ring-1 ring-primary-200 bg-primary-50/30'
                                                    : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                                            }`}
                                        >
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <p className={`text-xs font-semibold truncate ${isActive ? 'text-primary-900' : 'text-slate-800'}`}>
                                                        {tpl.nombre}
                                                    </p>
                                                    {tpl.Receptor && (
                                                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                                            {tpl.Receptor.rfc} · {tpl.Receptor.razon_social}
                                                        </p>
                                                    )}
                                                    <div className="flex items-center gap-2 mt-1.5 text-[10px] text-slate-500">
                                                        <span className="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded font-medium">
                                                            {count} {count === 1 ? 'concepto' : 'conceptos'}
                                                        </span>
                                                        <span>{tpl.moneda || 'MXN'}</span>
                                                        <span>{tpl.metodo_pago || 'PUE'}</span>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-0.5 shrink-0">
                                                    <button
                                                        type="button"
                                                        onClick={(e) => handleDuplicarPlantilla(tpl, e)}
                                                        title="Duplicar plantilla"
                                                        className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded"
                                                    >
                                                        <Copy className="w-3.5 h-3.5" />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={(e) => handleEliminarPlantilla(tpl, e)}
                                                        title="Eliminar plantilla"
                                                        className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Área de Trabajo a Ancho Completo */}
            <div className="space-y-5">
                    {/* Zona Drag & Drop compacta para importar Excel/CSV */}
                    <div
                        onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={handleDrop}
                        className={`border-2 border-dashed rounded-xl px-5 py-4 transition-colors flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                            isDragging
                                ? 'border-primary-500 bg-primary-50/50'
                                : 'border-slate-300 bg-slate-50/60 hover:border-slate-400'
                        }`}
                    >
                        <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-emerald-700 shrink-0">
                                <FileSpreadsheet className="w-5 h-5" />
                            </div>
                            <div>
                                <p className="text-xs font-semibold text-slate-800">
                                    Arrastra aquí tu archivo Excel (.xlsx) o CSV con los conceptos de la factura
                                </p>
                                <p className="text-[11px] text-slate-500">
                                    Columnas compatibles: ClaveProdServ, ClaveUnidad, Unidad, NoIdentificacion, Descripcion, Cantidad, ValorUnitario, Descuento, ObjetoImp, TasaIVA, RetencionISR, RetencionIVA.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isImporting}
                            className="px-3.5 py-2 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700 shrink-0"
                        >
                            Seleccionar archivo
                        </button>
                    </div>

                    {/* Advertencias de importación si existen */}
                    {importWarnings.length > 0 && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5">
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                                <div className="flex items-center gap-2 text-amber-900 font-semibold text-xs">
                                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                                    Observaciones detectadas al importar ({importWarnings.length} fila(s))
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setImportWarnings([])}
                                    className="text-amber-700 hover:text-amber-900"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                            <ul className="text-[11px] text-amber-800 space-y-0.5 list-disc pl-5 max-h-28 overflow-y-auto">
                                {importWarnings.map((w, i) => (
                                    <li key={i}>
                                        <span className="font-semibold">Fila {w.fila}:</span> {w.mensajes.join(' · ')}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {/* Card 1: Metadatos de Plantilla y Datos del Comprobante */}
                    <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-5 space-y-4">
                        {/* Barra superior de guardado de plantilla */}
                        <div className="flex flex-col md:flex-row md:items-end gap-3 pb-4 border-b border-slate-100">
                            <div className="flex-1">
                                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                                    Nombre de la Plantilla (para guardar y reutilizar)
                                </label>
                                <input
                                    type="text"
                                    value={nombrePlantilla}
                                    onChange={(e) => setNombrePlantilla(e.target.value)}
                                    placeholder="Ej. Igualas mensuales de soporte, Paquete instalación básica..."
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-primary-500"
                                />
                            </div>
                            <div className="md:w-64">
                                <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                                    Nota interna (opcional)
                                </label>
                                <input
                                    type="text"
                                    value={descripcionPlantilla}
                                    onChange={(e) => setDescripcionPlantilla(e.target.value)}
                                    placeholder="Referencia o comentario"
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-primary-500"
                                />
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => handleGuardarPlantilla(false)}
                                    disabled={isSavingPlantilla}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
                                >
                                    <Save className="w-3.5 h-3.5" />
                                    {activePlantillaId ? 'Actualizar Plantilla' : 'Guardar Plantilla'}
                                </button>
                                {activePlantillaId && (
                                    <button
                                        type="button"
                                        onClick={() => handleGuardarPlantilla(true)}
                                        disabled={isSavingPlantilla}
                                        className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold"
                                        title="Guardar una copia nueva sin sobreescribir la plantilla actual"
                                    >
                                        Guardar como nueva
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Datos Fiscales del CFDI */}
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
                            <div className="md:col-span-5 min-w-0">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Receptor (Cliente) <span className="text-red-500">*</span>
                                </label>
                                <div className="flex gap-1.5 min-w-0">
                                    <select
                                        value={selectedReceptorId}
                                        onChange={(e) => setSelectedReceptorId(e.target.value)}
                                        className="flex-1 min-w-0 w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-primary-500 truncate"
                                    >
                                        <option value="">-- Selecciona un receptor --</option>
                                        {receptores.map(r => (
                                            <option key={r.id} value={r.id}>
                                                {r.rfc} - {r.razon_social}
                                            </option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        onClick={() => setShowReceptorModal(true)}
                                        title="Nuevo Receptor"
                                        className="px-2.5 py-2 border border-slate-300 rounded-lg text-slate-600 hover:bg-slate-50 shrink-0"
                                    >
                                        <UserPlus className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>

                            <div className="md:col-span-4 min-w-0">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Uso CFDI</label>
                                <select
                                    value={facturaData.uso_cfdi}
                                    onChange={(e) => setFacturaData(prev => ({ ...prev, uso_cfdi: e.target.value }))}
                                    className="w-full min-w-0 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-primary-500 truncate"
                                >
                                    <option value="">-- Seleccionar --</option>
                                    {usosCfdiOpt.map(u => (
                                        <option key={u.clave} value={u.clave}>{u.clave} - {u.descripcion}</option>
                                    ))}
                                </select>
                            </div>

                            <div className="md:col-span-3 min-w-0">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Serie</label>
                                <select
                                    value={facturaData.serie}
                                    onChange={(e) => setFacturaData(prev => ({ ...prev, serie: e.target.value }))}
                                    className="w-full min-w-0 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-primary-500"
                                >
                                    {seriesDisponibles.length === 0 ? (
                                        <option value="A">Serie A</option>
                                    ) : (
                                        seriesDisponibles.map(s => (
                                            <option key={s.serie} value={s.serie}>
                                                {s.serie} (Sig. folio: {(s.ultimo_folio || 0) + 1})
                                            </option>
                                        ))
                                    )}
                                </select>
                            </div>

                            <div className="md:col-span-3 min-w-0">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Método de Pago</label>
                                <select
                                    value={facturaData.metodo_pago}
                                    onChange={(e) => {
                                        const mp = e.target.value;
                                        setFacturaData(prev => ({
                                            ...prev,
                                            metodo_pago: mp,
                                            forma_pago: mp === 'PPD' ? '99' : (prev.forma_pago === '99' ? '03' : prev.forma_pago)
                                        }));
                                    }}
                                    className="w-full min-w-0 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-primary-500 truncate"
                                >
                                    {metodosPagoOpt.length === 0 ? (
                                        <>
                                            <option value="PUE">PUE - Pago en una sola exhibición</option>
                                            <option value="PPD">PPD - Pago en parcialidades o diferido</option>
                                        </>
                                    ) : (
                                        metodosPagoOpt.map(m => (
                                            <option key={m.clave} value={m.clave}>{m.clave} - {m.descripcion}</option>
                                        ))
                                    )}
                                </select>
                            </div>

                            <div className="md:col-span-4 min-w-0">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Forma de Pago</label>
                                <select
                                    value={facturaData.forma_pago}
                                    onChange={(e) => setFacturaData(prev => ({ ...prev, forma_pago: e.target.value }))}
                                    disabled={facturaData.metodo_pago === 'PPD'}
                                    className="w-full min-w-0 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-primary-500 disabled:bg-slate-100 truncate"
                                >
                                    {formasPagoOpt.length === 0 ? (
                                        <>
                                            <option value="01">01 - Efectivo</option>
                                            <option value="03">03 - Transferencia electrónica de fondos</option>
                                            <option value="99">99 - Por definir</option>
                                        </>
                                    ) : (
                                        formasPagoOpt.map(f => (
                                            <option key={f.clave} value={f.clave}>{f.clave} - {f.descripcion}</option>
                                        ))
                                    )}
                                </select>
                            </div>

                            <div className="md:col-span-3 min-w-0">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha Emisión</label>
                                <input
                                    type="datetime-local"
                                    value={facturaData.fecha}
                                    onChange={(e) => setFacturaData(prev => ({ ...prev, fecha: e.target.value }))}
                                    className="w-full min-w-0 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-primary-500"
                                />
                            </div>

                            <div className="md:col-span-2 min-w-0">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Moneda</label>
                                <div className="flex gap-1 min-w-0">
                                    <select
                                        value={facturaData.moneda}
                                        onChange={(e) => setFacturaData(prev => ({
                                            ...prev,
                                            moneda: e.target.value,
                                            tipo_cambio: e.target.value === 'MXN' ? '1' : prev.tipo_cambio
                                        }))}
                                        className="w-full min-w-0 px-2 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                                    >
                                        <option value="MXN">MXN</option>
                                        <option value="USD">USD</option>
                                        <option value="EUR">EUR</option>
                                    </select>
                                    {facturaData.moneda !== 'MXN' && (
                                        <input
                                            type="number"
                                            step="0.0001"
                                            value={facturaData.tipo_cambio}
                                            onChange={(e) => setFacturaData(prev => ({ ...prev, tipo_cambio: e.target.value }))}
                                            placeholder="TC"
                                            className="w-20 shrink-0 px-2 py-2 text-xs border border-slate-300 rounded-lg"
                                        />
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Opciones de cálculo y correo */}
                        <div className="pt-2 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100">
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                                <input
                                    type="checkbox"
                                    checked={preciosIncluyenIva}
                                    onChange={(e) => setPreciosIncluyenIva(e.target.checked)}
                                    className="rounded border-slate-300 text-primary-600 focus:ring-primary-500"
                                />
                                Los precios unitarios ya incluyen IVA (desglosar automáticamente)
                            </label>

                            <div className="flex flex-wrap items-center gap-2">
                                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
                                    <input
                                        type="checkbox"
                                        checked={enviarCorreoAuto}
                                        onChange={(e) => setEnviarCorreoAuto(e.target.checked)}
                                        className="rounded border-slate-300 text-primary-600 focus:ring-primary-500"
                                    />
                                    <Mail className="w-3.5 h-3.5 text-slate-500" />
                                    Enviar correo al timbrar:
                                </label>
                                {enviarCorreoAuto && (
                                    <input
                                        type="text"
                                        value={correoDestinoAuto}
                                        onChange={(e) => setCorreoDestinoAuto(e.target.value)}
                                        placeholder="cliente@empresa.com"
                                        className="w-56 px-2.5 py-1 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-primary-500"
                                    />
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Card 2: Tabla Editable de Conceptos */}
                    <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
                        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <h2 className="text-sm font-bold text-slate-800">
                                    Conceptos de la Factura ({partidas.length})
                                </h2>
                                {resicoApplies && (
                                    <p className="text-[11px] text-amber-700 font-medium mt-0.5">
                                        Retención ISR RESICO 1.25% aplicada automáticamente (Emisor PF 626 a Receptor PM).
                                    </p>
                                )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setShowCatalogoModal(true)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-700"
                                >
                                    <Package className="w-3.5 h-3.5 text-slate-500" />
                                    Desde Catálogo
                                </button>
                                <button
                                    type="button"
                                    onClick={handleAddRow}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded-lg text-xs font-semibold"
                                >
                                    <Plus className="w-3.5 h-3.5" />
                                    Agregar Fila
                                </button>
                            </div>
                        </div>

                        <datalist id="sat-unidades-list">
                            {UNIDADES_SAT_COMUNES.map(u => (
                                <option key={u.clave} value={u.clave}>{u.clave} - {u.nombre}</option>
                            ))}
                        </datalist>

                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse min-w-[1360px]">
                                <thead>
                                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-500 whitespace-nowrap">
                                        <th className="py-2.5 pl-4 pr-2 w-10">#</th>
                                        <th className="py-2.5 px-2 w-[108px]">Clave SAT</th>
                                        <th className="py-2.5 px-2 w-[82px]">Cve. Unid.</th>
                                        <th className="py-2.5 px-2 w-[108px]">Unidad</th>
                                        <th className="py-2.5 px-2 w-[108px]">SKU / Cód.</th>
                                        <th className="py-2.5 px-2 min-w-[270px]">Descripción</th>
                                        <th className="py-2.5 px-2 w-[82px] text-right">Cant.</th>
                                        <th className="py-2.5 px-2 w-[116px] text-right">Precio Unit.</th>
                                        <th className="py-2.5 px-2 w-[96px] text-right">Desc.</th>
                                        <th className="py-2.5 px-2 w-[96px]">Obj. Imp.</th>
                                        <th className="py-2.5 px-2 w-[94px]">IVA</th>
                                        <th className="py-2.5 px-2 w-[98px]">Retenc.</th>
                                        <th className="py-2.5 px-2 w-[120px] text-right">Importe</th>
                                        <th className="py-2.5 pl-1 pr-3 w-[60px]"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 text-xs">
                                    {partidas.map((row, idx) => {
                                        const rowErrs = validationSummary.map[idx] || [];
                                        const qty = parseFloat(row.cantidad) || 0;
                                        const price = parseFloat(row.valor_unitario) || 0;
                                        const desc = parseFloat(row.descuento) || 0;
                                        const esObj = row.es_objeto_imp || '02';
                                        const tasaIva = (esObj === '02' && row.tipo_factor_iva !== 'Exento') ? (parseFloat(row.tasa_iva) || 0) : 0;
                                        const netPrice = preciosIncluyenIva && tasaIva > 0 ? (price / (1 + tasaIva)) : price;
                                        const netDesc = preciosIncluyenIva && tasaIva > 0 ? (desc / (1 + tasaIva)) : desc;
                                        const importeLinea = round2(round2(qty * netPrice) - round2(netDesc));

                                        return (
                                            <tr key={row._uid} className={rowErrs.length > 0 ? 'bg-red-50/30' : 'hover:bg-slate-50/60'}>
                                                <td className="py-2.5 pl-4 pr-2 align-top pt-3.5 text-slate-400 font-mono text-[11px] whitespace-nowrap">
                                                    <div className="flex items-center gap-1">
                                                        <span>{idx + 1}</span>
                                                        {rowErrs.length > 0 && (
                                                            <span title={rowErrs.join(' | ')} className="text-red-500">
                                                                <AlertTriangle className="w-3.5 h-3.5" />
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-1.5 align-top">
                                                    <input
                                                        type="text"
                                                        maxLength={8}
                                                        value={row.clave_prod_serv}
                                                        onChange={(e) => updateRow(idx, 'clave_prod_serv', e.target.value.replace(/\D/g, ''))}
                                                        placeholder="84111506"
                                                        className={`w-full min-w-[96px] px-2 py-1.5 font-mono text-xs border rounded-md focus:outline-none focus:border-primary-500 ${
                                                            String(row.clave_prod_serv || '').replace(/\D/g, '').length !== 8
                                                                ? 'border-red-300 bg-red-50/50'
                                                                : 'border-slate-200 bg-white'
                                                        }`}
                                                    />
                                                </td>
                                                <td className="py-2.5 px-1.5 align-top">
                                                    <input
                                                        type="text"
                                                        list="sat-unidades-list"
                                                        maxLength={5}
                                                        value={row.clave_unidad}
                                                        onChange={(e) => updateRow(idx, 'clave_unidad', e.target.value.toUpperCase())}
                                                        placeholder="E48"
                                                        className="w-full min-w-[70px] px-2 py-1.5 font-mono text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:border-primary-500"
                                                    />
                                                </td>
                                                <td className="py-2.5 px-1.5 align-top">
                                                    <input
                                                        type="text"
                                                        value={row.unidad}
                                                        onChange={(e) => updateRow(idx, 'unidad', e.target.value)}
                                                        placeholder="Servicio"
                                                        className="w-full min-w-[96px] px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:border-primary-500"
                                                    />
                                                </td>
                                                <td className="py-2.5 px-1.5 align-top">
                                                    <input
                                                        type="text"
                                                        value={row.no_identificacion}
                                                        onChange={(e) => updateRow(idx, 'no_identificacion', e.target.value)}
                                                        placeholder="Opcional"
                                                        className="w-full min-w-[96px] px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white focus:outline-none focus:border-primary-500"
                                                    />
                                                </td>
                                                <td className="py-2.5 px-1.5 align-top">
                                                    <textarea
                                                        rows={2}
                                                        value={row.descripcion}
                                                        onChange={(e) => updateRow(idx, 'descripcion', e.target.value)}
                                                        placeholder="Descripción del bien o servicio..."
                                                        className={`w-full min-w-[250px] px-2.5 py-1.5 text-xs leading-snug border rounded-md focus:outline-none focus:border-primary-500 resize-y ${
                                                            !String(row.descripcion || '').trim()
                                                                ? 'border-red-300 bg-red-50/50'
                                                                : 'border-slate-200 bg-white'
                                                        }`}
                                                    />
                                                </td>
                                                <td className="py-2.5 px-1.5 align-top">
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        min="0"
                                                        value={row.cantidad}
                                                        onChange={(e) => updateRow(idx, 'cantidad', e.target.value)}
                                                        className="w-full min-w-[70px] px-2 py-1.5 text-xs text-right font-mono border border-slate-200 rounded-md bg-white focus:outline-none focus:border-primary-500"
                                                    />
                                                </td>
                                                <td className="py-2.5 px-1.5 align-top">
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        min="0"
                                                        value={row.valor_unitario}
                                                        onChange={(e) => updateRow(idx, 'valor_unitario', e.target.value)}
                                                        placeholder="0.00"
                                                        className="w-full min-w-[104px] px-2 py-1.5 text-xs text-right font-mono border border-slate-200 rounded-md bg-white focus:outline-none focus:border-primary-500"
                                                    />
                                                </td>
                                                <td className="py-2.5 px-1.5 align-top">
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        min="0"
                                                        value={row.descuento}
                                                        onChange={(e) => updateRow(idx, 'descuento', e.target.value)}
                                                        className="w-full min-w-[84px] px-2 py-1.5 text-xs text-right font-mono border border-slate-200 rounded-md bg-white focus:outline-none focus:border-primary-500"
                                                    />
                                                </td>
                                                <td className="py-2.5 px-1.5 align-top">
                                                    <select
                                                        value={row.es_objeto_imp}
                                                        onChange={(e) => updateRow(idx, 'es_objeto_imp', e.target.value)}
                                                        className="w-full min-w-[86px] px-1.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                                                    >
                                                        <option value="02">02 - Sí</option>
                                                        <option value="01">01 - No</option>
                                                        <option value="03">03 - No desgl.</option>
                                                    </select>
                                                </td>
                                                <td className="py-2.5 px-1.5 align-top">
                                                    <select
                                                        value={getIvaOptionValue(row)}
                                                        onChange={(e) => handleIvaSelectChange(idx, e.target.value)}
                                                        disabled={row.es_objeto_imp === '01'}
                                                        className="w-full min-w-[84px] px-1.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white disabled:bg-slate-100"
                                                    >
                                                        <option value="0.16">16%</option>
                                                        <option value="0.08">8%</option>
                                                        <option value="0">0%</option>
                                                        <option value="Exento">Exento</option>
                                                    </select>
                                                </td>
                                                <td className="py-2.5 px-1.5 align-top whitespace-nowrap">
                                                    <div className="flex flex-col gap-1 items-start pt-0.5 text-[11px] text-slate-600">
                                                        <label className="inline-flex items-center gap-1 cursor-pointer">
                                                            <input
                                                                type="checkbox"
                                                                disabled={row.es_objeto_imp === '01' || resicoApplies}
                                                                checked={resicoApplies ? true : Boolean(row.retencion_isr)}
                                                                onChange={(e) => updateRow(idx, 'retencion_isr', e.target.checked)}
                                                                className="rounded border-slate-300"
                                                            />
                                                            ISR {resicoApplies ? '1.25%' : `${Math.round((parseFloat(row.retencion_isr_tasa) || 0.10) * 10000) / 100}%`}
                                                        </label>
                                                        <label className="inline-flex items-center gap-1 cursor-pointer">
                                                            <input
                                                                type="checkbox"
                                                                disabled={row.es_objeto_imp === '01'}
                                                                checked={Boolean(row.retencion_iva)}
                                                                onChange={(e) => updateRow(idx, 'retencion_iva', e.target.checked)}
                                                                className="rounded border-slate-300"
                                                            />
                                                            IVA 2/3
                                                        </label>
                                                    </div>
                                                </td>
                                                <td className="py-2.5 px-2 align-top pt-3.5 text-right font-mono font-semibold text-slate-800 whitespace-nowrap">
                                                    ${importeLinea.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </td>
                                                <td className="py-2.5 pl-1 pr-3 align-top pt-2.5 whitespace-nowrap">
                                                    <div className="flex items-center justify-end gap-0.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDuplicateRow(idx)}
                                                            title="Duplicar fila"
                                                            className="p-1 text-slate-400 hover:text-slate-700 rounded"
                                                        >
                                                            <Copy className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleRemoveRow(idx)}
                                                            title="Eliminar fila"
                                                            className="p-1 text-slate-400 hover:text-red-600 rounded"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Card 3: Resumen de Totales y Botones de Emisión (2 filas limpias sin solapamiento) */}
                    <div className="bg-white border border-slate-200 rounded-xl shadow-sm p-5 space-y-4">
                        {/* Fila 1: Totales fiscales con espacio amplio */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                            <div className="bg-slate-50 border border-slate-100 rounded-lg px-3.5 py-2.5">
                                <span className="block text-[11px] text-slate-500 font-medium">Subtotal</span>
                                <span className="block text-sm font-bold text-slate-800 font-mono whitespace-nowrap mt-0.5">
                                    ${totales.subtotal.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div className="bg-slate-50 border border-slate-100 rounded-lg px-3.5 py-2.5">
                                <span className="block text-[11px] text-slate-500 font-medium">Descuento</span>
                                <span className="block text-sm font-bold text-slate-700 font-mono whitespace-nowrap mt-0.5">
                                    -${totales.descuento.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div className="bg-slate-50 border border-slate-100 rounded-lg px-3.5 py-2.5">
                                <span className="block text-[11px] text-slate-500 font-medium">IVA Trasladado</span>
                                <span className="block text-sm font-bold text-slate-800 font-mono whitespace-nowrap mt-0.5">
                                    +${totales.totalTraslados.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div className="bg-slate-50 border border-slate-100 rounded-lg px-3.5 py-2.5">
                                <span className="block text-[11px] text-slate-500 font-medium">Retenciones</span>
                                <span className="block text-sm font-bold text-slate-700 font-mono whitespace-nowrap mt-0.5">
                                    -${totales.totalRetenciones.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                            <div className="col-span-2 sm:col-span-3 lg:col-span-1 bg-slate-900 text-white rounded-lg px-4 py-2.5">
                                <span className="block text-[11px] text-slate-300 font-semibold uppercase tracking-wide">
                                    Total ({facturaData.moneda})
                                </span>
                                <span className="block text-base font-bold text-white font-mono whitespace-nowrap mt-0.5">
                                    ${totales.total.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            </div>
                        </div>

                        {/* Fila 2: Advertencias y Botones de Acción */}
                        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                            <div className="min-h-[20px]">
                                {validationSummary.invalidCount > 0 ? (
                                    <p className="text-xs text-red-600 flex items-center gap-1.5 font-medium">
                                        <AlertTriangle className="w-4 h-4 shrink-0" />
                                        Completa los campos marcados en rojo ({validationSummary.invalidCount} fila(s)) antes de emitir.
                                    </p>
                                ) : (
                                    <p className="text-xs text-slate-500">
                                        {partidas.length} {partidas.length === 1 ? 'concepto listo' : 'conceptos listos'} para facturar.
                                    </p>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center justify-end gap-2">
                                <button
                                    type="button"
                                    onClick={handlePreview}
                                    disabled={isSubmitting || partidas.length === 0}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
                                >
                                    <Eye className="w-4 h-4" />
                                    Vista Previa
                                </button>

                                <button
                                    type="button"
                                    onClick={handleEnviarANuevaFactura}
                                    disabled={isSubmitting || partidas.length === 0}
                                    title="Abre estos conceptos en Nueva Factura si necesitas impuestos locales, CFDI relacionados o ajuste manual"
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
                                >
                                    Enviar a Nueva Factura
                                    <ArrowRight className="w-3.5 h-3.5" />
                                </button>

                                <button
                                    type="button"
                                    onClick={() => handleEmitir(true)}
                                    disabled={isSubmitting || !selectedReceptorId || partidas.length === 0}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
                                >
                                    <Save className="w-4 h-4" />
                                    Borrador
                                </button>

                                <button
                                    type="button"
                                    onClick={() => handleEmitir(false)}
                                    disabled={isSubmitting || !selectedReceptorId || partidas.length === 0 || validationSummary.invalidCount > 0}
                                    className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors disabled:opacity-50"
                                >
                                    <Send className="w-4 h-4" />
                                    {isSubmitting ? 'Procesando...' : 'Emitir y Timbrar'}
                                </button>
                            </div>
                        </div>
                    </div>
            </div>

            {/* Modal para agregar concepto desde el catálogo */}
            {showCatalogoModal && (
                <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden">
                        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                            <h3 className="text-sm font-bold text-slate-900">Agregar desde Catálogo de Conceptos</h3>
                            <button
                                type="button"
                                onClick={() => setShowCatalogoModal(false)}
                                className="p-1 text-slate-400 hover:text-slate-700 rounded"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>
                        <div className="p-3 border-b border-slate-100 bg-slate-50">
                            <div className="relative">
                                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={catalogoSearch}
                                    onChange={(e) => setCatalogoSearch(e.target.value)}
                                    placeholder="Buscar por descripción, clave SAT o SKU..."
                                    className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-primary-500"
                                    autoFocus
                                />
                            </div>
                        </div>
                        <div className="overflow-y-auto divide-y divide-slate-100 flex-1">
                            {filteredCatalogo.length === 0 ? (
                                <div className="p-8 text-center text-xs text-slate-400">
                                    No se encontraron conceptos en el catálogo de este emisor.
                                </div>
                            ) : (
                                filteredCatalogo.map(c => (
                                    <button
                                        key={c.id}
                                        type="button"
                                        onClick={() => handleAddFromCatalogo(c)}
                                        className="w-full text-left px-5 py-3 hover:bg-slate-50 flex items-center justify-between gap-4 transition-colors"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-xs font-semibold text-slate-800 truncate">{c.descripcion}</p>
                                            <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                                                SAT: {c.clave_prod_serv} · {c.clave_unidad} ({c.unidad || 'Pieza'})
                                                {c.no_identificacion ? ` · SKU: ${c.no_identificacion}` : ''}
                                            </p>
                                        </div>
                                        <span className="text-xs font-bold font-mono text-slate-700 shrink-0">
                                            ${parseFloat(c.valor_unitario || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}
                                        </span>
                                    </button>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Modal para crear receptor rápido */}
            <ReceptorModal
                isOpen={showReceptorModal}
                onClose={() => setShowReceptorModal(false)}
                onSaved={(newRec) => {
                    setReceptores(prev => [...prev, newRec]);
                    setSelectedReceptorId(String(newRec.id));
                    setShowReceptorModal(false);
                }}
            />
        </div>
    );
};

export default PlantillasFactura;
