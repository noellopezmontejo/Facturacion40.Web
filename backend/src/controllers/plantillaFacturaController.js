import { Op } from 'sequelize';
import { PlantillaFactura, Receptor, Concepto, Impuesto } from '../models/index.js';
import { getAuthorizedEmisorIds, canAccessEmisorId } from '../middleware/auth.js';
import {
    generarPlantillaXlsxBuffer,
    generarPlantillaCsvBuffer,
    parsearArchivoConceptos
} from '../utils/plantillaExcelHelper.js';

const sanitizeConceptosArray = (conceptos) => {
    if (!Array.isArray(conceptos)) return [];
    return conceptos
        .filter(c => c && typeof c === 'object')
        .slice(0, 500)
        .map(c => ({
            concepto_id: c.concepto_id ? Number(c.concepto_id) : null,
            clave_prod_serv: String(c.clave_prod_serv || '01010101').replace(/\D/g, '').slice(0, 8).padStart(8, '0'),
            clave_unidad: String(c.clave_unidad || 'H87').toUpperCase().slice(0, 5),
            unidad: String(c.unidad || 'Pieza').slice(0, 50),
            no_identificacion: String(c.no_identificacion || '').slice(0, 100),
            descripcion: String(c.descripcion || '').trim().slice(0, 1000),
            cantidad: Math.max(0.000001, parseFloat(c.cantidad) || 1),
            valor_unitario: Math.max(0, parseFloat(c.valor_unitario) || 0),
            descuento: Math.max(0, parseFloat(c.descuento) || 0),
            es_objeto_imp: ['01', '02', '03', '04'].includes(String(c.es_objeto_imp || '02')) ? String(c.es_objeto_imp || '02') : '02',
            tasa_iva: c.tasa_iva !== undefined && c.tasa_iva !== null ? Number(c.tasa_iva) : 0.16,
            tipo_factor_iva: c.tipo_factor_iva === 'Exento' ? 'Exento' : 'Tasa',
            retencion_isr: Boolean(c.retencion_isr),
            retencion_isr_tasa: parseFloat(c.retencion_isr_tasa) || 0.10,
            retencion_iva: Boolean(c.retencion_iva),
            cuenta_predial: String(c.cuenta_predial || '').slice(0, 150)
        }));
};

export const getPlantillas = async (req, res) => {
    try {
        const requestedEmisorId = req.query.emisorId || req.query.emisor_id || null;
        const allowedEmisorIds = await getAuthorizedEmisorIds(req, requestedEmisorId);

        const whereClause = {};
        if (allowedEmisorIds !== null) {
            if (allowedEmisorIds.length === 0) return res.json([]);
            whereClause.emisor_id = { [Op.in]: allowedEmisorIds };
        }

        const plantillas = await PlantillaFactura.findAll({
            where: whereClause,
            include: [
                { model: Receptor, attributes: ['id', 'rfc', 'razon_social', 'uso_cfdi', 'correo'] }
            ],
            order: [['updatedAt', 'DESC']]
        });

        res.json(plantillas);
    } catch (error) {
        console.error('Error listando plantillas de factura:', error);
        res.status(500).json({ message: 'Error al obtener las plantillas de factura.' });
    }
};

export const getPlantillaById = async (req, res) => {
    try {
        const plantilla = await PlantillaFactura.findByPk(req.params.id, {
            include: [
                { model: Receptor, attributes: ['id', 'rfc', 'razon_social', 'uso_cfdi', 'correo'] }
            ]
        });
        if (!plantilla) {
            return res.status(404).json({ message: 'Plantilla no encontrada.' });
        }
        if (!(await canAccessEmisorId(req, plantilla.emisor_id))) {
            return res.status(403).json({ message: 'No tienes permisos para acceder a esta plantilla.' });
        }
        res.json(plantilla);
    } catch (error) {
        console.error('Error obteniendo plantilla:', error);
        res.status(500).json({ message: 'Error al obtener la plantilla.' });
    }
};

export const createPlantilla = async (req, res) => {
    try {
        const emisorId = Number(req.body.emisor_id || req.body.emisorId);
        if (!emisorId) {
            return res.status(400).json({ message: 'El emisor_id es obligatorio.' });
        }
        if (!(await canAccessEmisorId(req, emisorId))) {
            return res.status(403).json({ message: 'No tienes permisos para crear plantillas en este emisor.' });
        }

        const nombre = String(req.body.nombre || '').trim();
        if (!nombre) {
            return res.status(400).json({ message: 'El nombre de la plantilla es obligatorio.' });
        }

        const conceptos = sanitizeConceptosArray(req.body.conceptos);
        if (conceptos.length === 0) {
            return res.status(400).json({ message: 'Agrega al menos un concepto para guardar la plantilla.' });
        }

        const receptorId = req.body.receptor_id ? Number(req.body.receptor_id) : null;
        if (receptorId) {
            const rec = await Receptor.findByPk(receptorId);
            if (!rec || Number(rec.emisor_id) !== emisorId) {
                return res.status(400).json({ message: 'El receptor seleccionado no pertenece a este emisor.' });
            }
        }

        const nueva = await PlantillaFactura.create({
            emisor_id: emisorId,
            usuario_id: req.usuario?.id || null,
            receptor_id: receptorId,
            nombre: nombre.slice(0, 150),
            descripcion: req.body.descripcion ? String(req.body.descripcion).trim().slice(0, 1000) : null,
            tipo_documento_id: Number(req.body.tipo_documento_id) || 1,
            serie: req.body.serie ? String(req.body.serie).slice(0, 20) : 'A',
            uso_cfdi: req.body.uso_cfdi ? String(req.body.uso_cfdi).slice(0, 5) : null,
            forma_pago: req.body.forma_pago ? String(req.body.forma_pago).slice(0, 5) : '03',
            metodo_pago: req.body.metodo_pago ? String(req.body.metodo_pago).slice(0, 5) : 'PUE',
            moneda: req.body.moneda ? String(req.body.moneda).slice(0, 5) : 'MXN',
            precios_incluyen_iva: Boolean(req.body.precios_incluyen_iva),
            conceptos
        });

        const conRelaciones = await PlantillaFactura.findByPk(nueva.id, {
            include: [{ model: Receptor, attributes: ['id', 'rfc', 'razon_social', 'uso_cfdi', 'correo'] }]
        });

        res.status(201).json(conRelaciones);
    } catch (error) {
        console.error('Error creando plantilla de factura:', error);
        res.status(500).json({ message: 'Error al guardar la plantilla.' });
    }
};

export const updatePlantilla = async (req, res) => {
    try {
        const plantilla = await PlantillaFactura.findByPk(req.params.id);
        if (!plantilla) {
            return res.status(404).json({ message: 'Plantilla no encontrada.' });
        }
        if (!(await canAccessEmisorId(req, plantilla.emisor_id))) {
            return res.status(403).json({ message: 'No tienes permisos para modificar esta plantilla.' });
        }

        const nombre = req.body.nombre !== undefined ? String(req.body.nombre).trim() : plantilla.nombre;
        if (!nombre) {
            return res.status(400).json({ message: 'El nombre de la plantilla es obligatorio.' });
        }

        const conceptos = req.body.conceptos !== undefined
            ? sanitizeConceptosArray(req.body.conceptos)
            : plantilla.conceptos;

        if (conceptos.length === 0) {
            return res.status(400).json({ message: 'La plantilla debe contener al menos un concepto.' });
        }

        let receptorId = plantilla.receptor_id;
        if (req.body.receptor_id !== undefined) {
            receptorId = req.body.receptor_id ? Number(req.body.receptor_id) : null;
            if (receptorId) {
                const rec = await Receptor.findByPk(receptorId);
                if (!rec || Number(rec.emisor_id) !== Number(plantilla.emisor_id)) {
                    return res.status(400).json({ message: 'El receptor seleccionado no pertenece a este emisor.' });
                }
            }
        }

        await plantilla.update({
            nombre: nombre.slice(0, 150),
            descripcion: req.body.descripcion !== undefined ? (req.body.descripcion ? String(req.body.descripcion).trim().slice(0, 1000) : null) : plantilla.descripcion,
            receptor_id: receptorId,
            tipo_documento_id: req.body.tipo_documento_id !== undefined ? (Number(req.body.tipo_documento_id) || 1) : plantilla.tipo_documento_id,
            serie: req.body.serie !== undefined ? String(req.body.serie || 'A').slice(0, 20) : plantilla.serie,
            uso_cfdi: req.body.uso_cfdi !== undefined ? (req.body.uso_cfdi ? String(req.body.uso_cfdi).slice(0, 5) : null) : plantilla.uso_cfdi,
            forma_pago: req.body.forma_pago !== undefined ? String(req.body.forma_pago || '03').slice(0, 5) : plantilla.forma_pago,
            metodo_pago: req.body.metodo_pago !== undefined ? String(req.body.metodo_pago || 'PUE').slice(0, 5) : plantilla.metodo_pago,
            moneda: req.body.moneda !== undefined ? String(req.body.moneda || 'MXN').slice(0, 5) : plantilla.moneda,
            precios_incluyen_iva: req.body.precios_incluyen_iva !== undefined ? Boolean(req.body.precios_incluyen_iva) : plantilla.precios_incluyen_iva,
            conceptos
        });

        const actualizada = await PlantillaFactura.findByPk(plantilla.id, {
            include: [{ model: Receptor, attributes: ['id', 'rfc', 'razon_social', 'uso_cfdi', 'correo'] }]
        });

        res.json(actualizada);
    } catch (error) {
        console.error('Error actualizando plantilla de factura:', error);
        res.status(500).json({ message: 'Error al actualizar la plantilla.' });
    }
};

export const deletePlantilla = async (req, res) => {
    try {
        const plantilla = await PlantillaFactura.findByPk(req.params.id);
        if (!plantilla) {
            return res.status(404).json({ message: 'Plantilla no encontrada.' });
        }
        if (!(await canAccessEmisorId(req, plantilla.emisor_id))) {
            return res.status(403).json({ message: 'No tienes permisos para eliminar esta plantilla.' });
        }
        await plantilla.destroy();
        res.json({ message: 'Plantilla eliminada correctamente.' });
    } catch (error) {
        console.error('Error eliminando plantilla de factura:', error);
        res.status(500).json({ message: 'Error al eliminar la plantilla.' });
    }
};

export const descargarPlantillaArchivo = async (req, res) => {
    try {
        const formato = String(req.query.formato || 'xlsx').toLowerCase();
        if (formato === 'csv') {
            const csvBuf = generarPlantillaCsvBuffer();
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', 'attachment; filename="Plantilla_Conceptos_CFDI40.csv"');
            return res.send(csvBuf);
        }

        const xlsxBuf = generarPlantillaXlsxBuffer();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="Plantilla_Conceptos_CFDI40.xlsx"');
        return res.send(xlsxBuf);
    } catch (error) {
        console.error('Error generando archivo de plantilla:', error);
        res.status(500).json({ message: 'No se pudo generar el archivo de plantilla.' });
    }
};

export const importarArchivoPlantilla = async (req, res) => {
    try {
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ message: 'No se recibió ningún archivo (.xlsx o .csv).' });
        }

        const emisorId = Number(req.body.emisor_id || req.body.emisorId || req.query.emisorId || 0);
        if (emisorId && !(await canAccessEmisorId(req, emisorId))) {
            return res.status(403).json({ message: 'No tienes permisos para importar en este emisor.' });
        }

        const resultado = await parsearArchivoConceptos(req.file.buffer, req.file.originalname);

        // Si tenemos emisorId, intentar vincular coincidencias exactas con conceptos ya existentes del catálogo
        if (emisorId) {
            const catalogo = await Concepto.findAll({
                where: { emisor_id: emisorId },
                include: [Impuesto]
            });

            resultado.partidas = resultado.partidas.map(p => {
                const match = catalogo.find(c =>
                    c.clave_prod_serv === p.clave_prod_serv &&
                    c.clave_unidad === p.clave_unidad &&
                    c.descripcion.trim().toLowerCase() === p.descripcion.trim().toLowerCase()
                );
                if (match) {
                    return { ...p, concepto_id: match.id, encontrado_en_catalogo: true };
                }
                return { ...p, concepto_id: null, encontrado_en_catalogo: false };
            });
        }

        res.json(resultado);
    } catch (error) {
        console.error('Error importando archivo de plantilla:', error);
        res.status(400).json({ message: error.message || 'No se pudo leer el archivo proporcionado.' });
    }
};
