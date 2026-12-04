import express from 'express';
import multer from 'multer';
import path from 'path';
import {
    getPlantillas,
    getPlantillaById,
    createPlantilla,
    updatePlantilla,
    deletePlantilla,
    descargarPlantillaArchivo,
    importarArchivoPlantilla
} from '../controllers/plantillaFacturaController.js';
import { verifyToken, checkEmisorPermission } from '../middleware/auth.js';

const router = express.Router();

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB máximo
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (ext === '.xlsx' || ext === '.csv') {
            return cb(null, true);
        }
        return cb(new Error('Formato no permitido. Sube un archivo Excel (.xlsx) o CSV (.csv).'));
    }
});

router.use(verifyToken);

// Descarga e importación de archivos de plantilla
router.get('/formato', descargarPlantillaArchivo);
router.post('/importar', (req, res, next) => {
    upload.single('archivo')(req, res, (err) => {
        if (err) {
            return res.status(400).json({ message: err.message || 'Error al subir el archivo.' });
        }
        next();
    });
}, checkEmisorPermission, importarArchivoPlantilla);

// CRUD de plantillas guardadas por emisor
router.get('/', checkEmisorPermission, getPlantillas);
router.get('/:id', getPlantillaById);
router.post('/', checkEmisorPermission, createPlantilla);
router.put('/:id', updatePlantilla);
router.delete('/:id', deletePlantilla);

export default router;
