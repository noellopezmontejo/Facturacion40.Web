import AdmZip from 'adm-zip';
import xml2js from 'xml2js';

const TEMPLATE_HEADERS = [
    'ClaveProdServ',
    'ClaveUnidad',
    'Unidad',
    'NoIdentificacion',
    'Descripcion',
    'Cantidad',
    'ValorUnitario',
    'Descuento',
    'ObjetoImp',
    'TasaIVA',
    'RetencionISR',
    'RetencionIVA',
    'CuentaPredial'
];

const SAMPLE_ROWS = [
    [
        '84111506',
        'E48',
        'Servicio',
        'SRV-001',
        'Servicios profesionales de consultoría y soporte técnico mensual',
        1,
        5000.00,
        0,
        '02',
        '16',
        '0',
        'NO',
        ''
    ],
    [
        '43211503',
        'H87',
        'Pieza',
        'PROD-002',
        'Equipo de cómputo portátil 15 pulgadas 16GB RAM',
        2,
        12500.00,
        500.00,
        '02',
        '16',
        '0',
        'NO',
        ''
    ]
];

const INSTRUCTIONS_ROWS = [
    ['Columna', 'Obligatorio', 'Formato / Valores Permitidos', 'Descripción y Ejemplo SAT CFDI 4.0'],
    ['ClaveProdServ', 'Sí', '8 dígitos numéricos', 'Clave de Producto o Servicio del catálogo SAT (ej. 84111506, 43211503, 01010101).'],
    ['ClaveUnidad', 'Sí', '2 a 5 caracteres alfanuméricos', 'Clave de Unidad SAT: E48 (Unidad de servicio), H87 (Pieza), ACT (Actividad), KGM (Kilogramo), LTR (Litro), XBX (Caja).'],
    ['Unidad', 'No', 'Texto libre (máx. 50 chars)', 'Nombre descriptivo de la unidad (ej. Servicio, Pieza, Caja). Si se omite, se infiere de ClaveUnidad.'],
    ['NoIdentificacion', 'No', 'Texto libre (SKU/Código)', 'Número de parte, clave interna o SKU del producto o servicio.'],
    ['Descripcion', 'Sí', 'Texto (máx. 1000 chars)', 'Descripción clara del bien o servicio que aparecerá en el CFDI.'],
    ['Cantidad', 'Sí', 'Número mayor a 0', 'Cantidad de unidades (acepta decimales, ej. 1, 2.5, 10).'],
    ['ValorUnitario', 'Sí', 'Número >= 0', 'Precio unitario sin comas ni signo de pesos (aunque el importador limpia $, comas).'],
    ['Descuento', 'No', 'Número >= 0 (default 0)', 'Importe de descuento aplicado a la partida.'],
    ['ObjetoImp', 'No', '01, 02, 03 o 04 (default 02)', '01 = No objeto de impuesto, 02 = Sí objeto de impuesto, 03 = Sí objeto y no obligado al desglose, 04 = Sí objeto y no causa impuesto.'],
    ['TasaIVA', 'No', '16, 8, 0 o Exento (default 16)', 'Tasa de IVA trasladado (acepta 16 o 0.16, 8 o 0.08, 0, Exento). Se ignora si ObjetoImp = 01.'],
    ['RetencionISR', 'No', '0, 10, 1.25, SI o NO', 'Retención de ISR: 0 o NO (sin retención), 10 o SI (10% honorarios), 1.25 (RESICO).'],
    ['RetencionIVA', 'No', 'SI o NO (default NO)', 'Retención de IVA 2/3 partes (10.6667%): escriba SI o NO.'],
    ['CuentaPredial', 'No', 'Texto numérico', 'Solo requerido para recibos de arrendamiento de inmuebles.']
];

const escapeXml = (str) => {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
};

const colIndexToLetter = (idx) => {
    let letter = '';
    let n = idx + 1;
    while (n > 0) {
        const mod = (n - 1) % 26;
        letter = String.fromCharCode(65 + mod) + letter;
        n = Math.floor((n - 1) / 26);
    }
    return letter;
};

const colLetterToIndex = (letters) => {
    let idx = 0;
    const upper = String(letters || '').toUpperCase();
    for (let i = 0; i < upper.length; i++) {
        idx = idx * 26 + (upper.charCodeAt(i) - 64);
    }
    return idx - 1;
};

const buildSheetXml = (rows, colWidths, freezeTopRow = true) => {
    const colsXml = colWidths
        .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
        .join('');

    const rowsXml = rows.map((row, rIdx) => {
        const rowNum = rIdx + 1;
        const isHeader = rIdx === 0;
        const cellsXml = row.map((val, cIdx) => {
            const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
            if (isHeader) {
                return `<c r="${ref}" t="inlineStr" s="1"><is><t>${escapeXml(val)}</t></is></c>`;
            }
            if (typeof val === 'number' && Number.isFinite(val)) {
                const styleId = (cIdx === 6 || cIdx === 7) ? 3 : 2;
                return `<c r="${ref}" s="${styleId}"><v>${val}</v></c>`;
            }
            return `<c r="${ref}" t="inlineStr" s="2"><is><t>${escapeXml(val)}</t></is></c>`;
        }).join('');
        const ht = isHeader ? ' ht="24" customHeight="1"' : ' ht="20" customHeight="1"';
        return `<row r="${rowNum}"${ht}>${cellsXml}</row>`;
    }).join('');

    const sheetViews = freezeTopRow
        ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
        : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
${sheetViews}
<sheetFormatPr defaultRowHeight="18"/>
<cols>${colsXml}</cols>
<sheetData>${rowsXml}</sheetData>
</worksheet>`;
};

/**
 * Genera un archivo .xlsx válido con hoja de Conceptos (con ejemplos) y hoja de Instrucciones SAT.
 */
export const generarPlantillaXlsxBuffer = () => {
    const zip = new AdmZip();

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Conceptos" sheetId="1" r:id="rId1"/>
    <sheet name="Instrucciones_SAT" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

    const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="10"/><name val="Calibri"/><color rgb="FF1E293B"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="4">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment vertical="center"/>
    </xf>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center"/>
    </xf>
  </cellXfs>
</styleSheet>`;

    const sheet1Xml = buildSheetXml(
        [TEMPLATE_HEADERS, ...SAMPLE_ROWS],
        [16, 13, 14, 18, 48, 12, 16, 14, 12, 12, 14, 14, 18],
        true
    );
    const sheet2Xml = buildSheetXml(
        INSTRUCTIONS_ROWS,
        [20, 14, 34, 72],
        true
    );

    zip.addFile('[Content_Types].xml', Buffer.from(contentTypes, 'utf8'));
    zip.addFile('_rels/.rels', Buffer.from(rootRels, 'utf8'));
    zip.addFile('xl/workbook.xml', Buffer.from(workbookXml, 'utf8'));
    zip.addFile('xl/_rels/workbook.xml.rels', Buffer.from(workbookRels, 'utf8'));
    zip.addFile('xl/styles.xml', Buffer.from(stylesXml, 'utf8'));
    zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(sheet1Xml, 'utf8'));
    zip.addFile('xl/worksheets/sheet2.xml', Buffer.from(sheet2Xml, 'utf8'));

    return zip.toBuffer();
};

/**
 * Genera una plantilla CSV con BOM UTF-8 (compatible con Excel en español).
 */
export const generarPlantillaCsvBuffer = () => {
    const csvEscape = (v) => {
        const s = String(v ?? '');
        if (s.includes(',') || s.includes('"') || s.includes('\n')) {
            return `"${s.replace(/"/g, '""')}"`;
        }
        return s;
    };
    const lines = [TEMPLATE_HEADERS, ...SAMPLE_ROWS].map(row => row.map(csvEscape).join(','));
    return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
};

/**
 * Normaliza un encabezado eliminando acentos, espacios y símbolos.
 */
const normalizeHeader = (text) => {
    return String(text || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
};

const HEADER_ALIASES = {
    clave_prod_serv: ['claveprodserv', 'clavesat', 'prodserv', 'claveproducto', 'claveproductoservicio', 'sat', 'clave'],
    clave_unidad: ['claveunidad', 'claveunidadsat', 'cveunidad', 'unidadsat'],
    unidad: ['unidad', 'nombreunidad', 'medida', 'unidadmedida'],
    no_identificacion: ['noidentificacion', 'sku', 'codigo', 'claveinterna', 'parte', 'noparte', 'identificacion'],
    descripcion: ['descripcion', 'concepto', 'producto', 'servicio', 'detalle', 'nombre'],
    cantidad: ['cantidad', 'cant', 'qty', 'unidades'],
    valor_unitario: ['valorunitario', 'precio', 'preciounitario', 'punitario', 'pu', 'costo', 'importeu'],
    descuento: ['descuento', 'desc', 'rebaja'],
    es_objeto_imp: ['objetoimp', 'esobjetoimp', 'objetoimpuesto', 'objimp'],
    tasa_iva: ['tasaiva', 'iva', 'impuestoiva', 'porcentajeiva', 'tasa'],
    retencion_isr: ['retencionisr', 'retisr', 'isr', 'isrretenido'],
    retencion_iva: ['retencioniva', 'retiva', 'ivaretenido'],
    cuenta_predial: ['cuentapredial', 'predial']
};

const mapHeaderToField = (rawHeader) => {
    const norm = normalizeHeader(rawHeader);
    if (!norm) return null;
    for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
        if (aliases.includes(norm)) return field;
    }
    return null;
};

const parseCsvRows = (text) => {
    const cleaned = text.replace(/^\uFEFF/, '');
    const firstLine = cleaned.split(/\r?\n/)[0] || '';
    const commaCount = (firstLine.match(/,/g) || []).length;
    const semiCount = (firstLine.match(/;/g) || []).length;
    const delimiter = semiCount > commaCount ? ';' : ',';

    const rows = [];
    let currentRow = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < cleaned.length; i++) {
        const ch = cleaned[i];
        const next = cleaned[i + 1];

        if (inQuotes) {
            if (ch === '"' && next === '"') {
                currentField += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                currentField += ch;
            }
        } else {
            if (ch === '"') {
                inQuotes = true;
            } else if (ch === delimiter) {
                currentRow.push(currentField);
                currentField = '';
            } else if (ch === '\r' && next === '\n') {
                currentRow.push(currentField);
                rows.push(currentRow);
                currentRow = [];
                currentField = '';
                i++;
            } else if (ch === '\n' || ch === '\r') {
                currentRow.push(currentField);
                rows.push(currentRow);
                currentRow = [];
                currentField = '';
            } else {
                currentField += ch;
            }
        }
    }
    if (currentField.length > 0 || currentRow.length > 0) {
        currentRow.push(currentField);
        rows.push(currentRow);
    }
    return rows;
};

const extractTextFromNode = (node) => {
    if (node === null || node === undefined) return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (typeof node === 'object') {
        if (node._ !== undefined) return String(node._);
        if (Array.isArray(node.t)) return node.t.map(extractTextFromNode).join('');
        if (node.t !== undefined) return extractTextFromNode(node.t);
        if (Array.isArray(node.r)) return node.r.map(r => extractTextFromNode(r.t)).join('');
        if (node.r !== undefined) return extractTextFromNode(node.r);
    }
    return '';
};

const parseXlsxRows = async (buffer) => {
    const zip = new AdmZip(buffer);
    const parser = new xml2js.Parser({ explicitArray: true, preserveChildrenOrder: true });

    // 1. Leer sharedStrings si existe
    const sharedStrings = [];
    const ssEntry = zip.getEntry('xl/sharedStrings.xml');
    if (ssEntry) {
        const ssXml = ssEntry.getData().toString('utf8');
        const ssDoc = await parser.parseStringPromise(ssXml);
        const siList = ssDoc?.sst?.si || [];
        for (const si of siList) {
            sharedStrings.push(extractTextFromNode(si));
        }
    }

    // 2. Determinar qué hoja leer (priorizar "Conceptos", si no la primera hoja)
    let sheetPath = 'xl/worksheets/sheet1.xml';
    const wbEntry = zip.getEntry('xl/workbook.xml');
    const wbRelsEntry = zip.getEntry('xl/_rels/workbook.xml.rels');

    if (wbEntry && wbRelsEntry) {
        try {
            const wbDoc = await parser.parseStringPromise(wbEntry.getData().toString('utf8'));
            const relsDoc = await parser.parseStringPromise(wbRelsEntry.getData().toString('utf8'));
            const sheets = wbDoc?.workbook?.sheets?.[0]?.sheet || [];
            const rels = relsDoc?.Relationships?.Relationship || [];

            const targetSheet = sheets.find(s => normalizeHeader(s.$?.name) === 'conceptos') || sheets[0];
            const rId = targetSheet?.$?.['r:id'];
            if (rId) {
                const rel = rels.find(r => r.$?.Id === rId);
                const target = rel?.$?.Target;
                if (target) {
                    sheetPath = target.startsWith('/')
                        ? target.slice(1)
                        : target.startsWith('xl/')
                            ? target
                            : `xl/${target.replace(/^\.\//, '')}`;
                }
            }
        } catch (err) {
            // fallback to sheet1.xml
        }
    }

    const sheetEntry = zip.getEntry(sheetPath) || zip.getEntry('xl/worksheets/sheet1.xml');
    if (!sheetEntry) {
        throw new Error('No se encontró ninguna hoja de cálculo válida dentro del archivo .xlsx.');
    }

    const sheetDoc = await parser.parseStringPromise(sheetEntry.getData().toString('utf8'));
    const xmlRows = sheetDoc?.worksheet?.sheetData?.[0]?.row || [];

    const rows = [];
    for (const xmlRow of xmlRows) {
        const cells = xmlRow.c || [];
        const rowArr = [];
        for (const cell of cells) {
            const ref = cell.$?.r || '';
            const colMatch = ref.match(/^([A-Z]+)/i);
            const colIdx = colMatch ? colLetterToIndex(colMatch[1]) : rowArr.length;
            const cellType = cell.$?.t || '';

            let value = '';
            if (cellType === 's') {
                const ssIdx = parseInt(cell.v?.[0], 10);
                value = Number.isInteger(ssIdx) && sharedStrings[ssIdx] !== undefined ? sharedStrings[ssIdx] : '';
            } else if (cellType === 'inlineStr') {
                value = extractTextFromNode(cell.is?.[0]);
            } else if (cellType === 'b') {
                value = cell.v?.[0] === '1' ? 'SI' : 'NO';
            } else {
                value = cell.v?.[0] !== undefined ? String(cell.v[0]) : '';
            }

            while (rowArr.length < colIdx) rowArr.push('');
            rowArr[colIdx] = value;
        }
        rows.push(rowArr);
    }

    return rows;
};

const parseNumericClean = (val, fallback = 0) => {
    if (val === null || val === undefined || val === '') return fallback;
    if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
    const cleaned = String(val).replace(/[$,\s%]/g, '').trim();
    if (!cleaned) return fallback;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : NaN;
};

const UNIDAD_DEFAULTS = {
    E48: 'Servicio',
    H87: 'Pieza',
    ACT: 'Actividad',
    KGM: 'Kilogramo',
    LTR: 'Litro',
    XBX: 'Caja',
    MTR: 'Metro',
    HUR: 'Hora',
    DAY: 'Día',
    MON: 'Mes'
};

/**
 * Parsea y valida un archivo .xlsx o .csv con conceptos para CFDI 4.0.
 */
export const parsearArchivoConceptos = async (buffer, filename = '') => {
    const lowerName = String(filename || '').toLowerCase();
    let rawRows;

    if (lowerName.endsWith('.xlsx')) {
        rawRows = await parseXlsxRows(buffer);
    } else if (lowerName.endsWith('.csv') || lowerName.endsWith('.txt')) {
        rawRows = parseCsvRows(buffer.toString('utf8'));
    } else {
        // Intentar detectar por firma ZIP (PK)
        if (buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
            rawRows = await parseXlsxRows(buffer);
        } else {
            rawRows = parseCsvRows(buffer.toString('utf8'));
        }
    }

    // Buscar fila de encabezados (la primera fila no vacía que reconozca al menos 2 columnas)
    let headerRowIdx = -1;
    let colMap = {};

    for (let i = 0; i < Math.min(rawRows.length, 15); i++) {
        const row = rawRows[i] || [];
        const candidateMap = {};
        let matchedCount = 0;
        row.forEach((cell, idx) => {
            const field = mapHeaderToField(cell);
            if (field && candidateMap[field] === undefined) {
                candidateMap[field] = idx;
                matchedCount++;
            }
        });
        if (matchedCount >= 2 && (candidateMap.descripcion !== undefined || candidateMap.clave_prod_serv !== undefined)) {
            headerRowIdx = i;
            colMap = candidateMap;
            break;
        }
    }

    if (headerRowIdx === -1) {
        throw new Error('No se reconocieron los encabezados de la plantilla. Asegúrate de usar la plantilla oficial (ClaveProdServ, ClaveUnidad, Descripcion, Cantidad, ValorUnitario).');
    }

    const partidas = [];
    const errores = [];

    for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
        const row = rawRows[r] || [];
        const filaExcel = r + 1;

        // Omitir filas completamente vacías
        const hasAnyValue = row.some(c => String(c ?? '').trim() !== '');
        if (!hasAnyValue) continue;

        const getVal = (field) => {
            const idx = colMap[field];
            return idx !== undefined ? String(row[idx] ?? '').trim() : '';
        };

        const rowErrors = [];

        // ClaveProdServ (SAT 8 dígitos)
        let claveProdServ = getVal('clave_prod_serv').replace(/\D/g, '');
        if (!claveProdServ) {
            claveProdServ = '01010101';
            rowErrors.push('Falta ClaveProdServ (se asignó 01010101 temporalmente)');
        } else if (claveProdServ.length === 7) {
            // Excel a veces quita el cero inicial de claves como 01010101 -> 1010101
            claveProdServ = '0' + claveProdServ;
        } else if (claveProdServ.length !== 8) {
            rowErrors.push(`ClaveProdServ "${claveProdServ}" debe tener exactamente 8 dígitos SAT`);
        }

        // ClaveUnidad
        let claveUnidad = getVal('clave_unidad').toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!claveUnidad) {
            claveUnidad = 'H87';
            rowErrors.push('Falta ClaveUnidad (se asignó H87 por defecto)');
        } else if (claveUnidad.length < 2 || claveUnidad.length > 5) {
            rowErrors.push(`ClaveUnidad "${claveUnidad}" inválida`);
        }

        const unidad = getVal('unidad') || UNIDAD_DEFAULTS[claveUnidad] || 'Pieza';
        const noIdentificacion = getVal('no_identificacion').slice(0, 100);
        const descripcion = getVal('descripcion').slice(0, 1000);

        if (!descripcion) {
            rowErrors.push('La descripción es obligatoria');
        }

        const cantidad = parseNumericClean(getVal('cantidad'), NaN);
        if (!Number.isFinite(cantidad) || cantidad <= 0) {
            rowErrors.push('La cantidad debe ser un número mayor a 0');
        }

        const valorUnitario = parseNumericClean(getVal('valor_unitario'), NaN);
        if (!Number.isFinite(valorUnitario) || valorUnitario < 0) {
            rowErrors.push('El ValorUnitario debe ser un número válido >= 0');
        }

        const descuento = parseNumericClean(getVal('descuento'), 0);
        if (!Number.isFinite(descuento) || descuento < 0) {
            rowErrors.push('El Descuento debe ser un número >= 0');
        }

        // ObjetoImp
        let objetoImpRaw = getVal('es_objeto_imp').replace(/\D/g, '');
        if (objetoImpRaw.length === 1) objetoImpRaw = '0' + objetoImpRaw;
        const esObjetoImp = ['01', '02', '03', '04'].includes(objetoImpRaw) ? objetoImpRaw : '02';

        // TasaIVA
        const tasaIvaRaw = getVal('tasa_iva').toLowerCase();
        let tasaIva = 0.16;
        let tipoFactorIva = 'Tasa';

        if (esObjetoImp === '01') {
            tasaIva = 0;
            tipoFactorIva = 'Tasa';
        } else if (tasaIvaRaw.includes('exent')) {
            tasaIva = 0;
            tipoFactorIva = 'Exento';
        } else if (tasaIvaRaw !== '') {
            const parsedRate = parseNumericClean(tasaIvaRaw, 16);
            if (!Number.isFinite(parsedRate) || parsedRate < 0) {
                rowErrors.push(`TasaIVA "${tasaIvaRaw}" no reconocida (usa 16, 8, 0 o Exento)`);
            } else {
                tasaIva = parsedRate > 1 ? parsedRate / 100 : parsedRate;
                // Redondear a 6 decimales SAT
                tasaIva = Math.round(tasaIva * 1000000) / 1000000;
            }
        }

        // Retencion ISR
        const retIsrRaw = getVal('retencion_isr').toLowerCase();
        let retencionIsr = false;
        let retencionIsrTasa = 0.10;
        if (retIsrRaw && !['0', 'no', 'false', 'n', '0%'].includes(retIsrRaw)) {
            if (['si', 'sí', 'true', 's', 'yes'].includes(retIsrRaw)) {
                retencionIsr = true;
                retencionIsrTasa = 0.10;
            } else {
                const parsedIsr = parseNumericClean(retIsrRaw, 0);
                if (Number.isFinite(parsedIsr) && parsedIsr > 0) {
                    retencionIsr = true;
                    retencionIsrTasa = parsedIsr > 1 ? parsedIsr / 100 : parsedIsr;
                }
            }
        }

        // Retencion IVA
        const retIvaRaw = getVal('retencion_iva').toLowerCase();
        let retencionIva = false;
        if (retIvaRaw && !['0', 'no', 'false', 'n', '0%'].includes(retIvaRaw)) {
            if (['si', 'sí', 'true', 's', 'yes'].includes(retIvaRaw)) {
                retencionIva = true;
            } else {
                const parsedRetIva = parseNumericClean(retIvaRaw, 0);
                if (Number.isFinite(parsedRetIva) && parsedRetIva > 0) {
                    retencionIva = true;
                }
            }
        }

        const cuentaPredial = getVal('cuenta_predial').slice(0, 150);

        if (rowErrors.length > 0) {
            errores.push({ fila: filaExcel, mensajes: rowErrors });
        }

        partidas.push({
            clave_prod_serv: claveProdServ.slice(0, 8),
            clave_unidad: claveUnidad.slice(0, 5),
            unidad: unidad.slice(0, 50),
            no_identificacion: noIdentificacion,
            descripcion,
            cantidad: Number.isFinite(cantidad) && cantidad > 0 ? cantidad : 1,
            valor_unitario: Number.isFinite(valorUnitario) && valorUnitario >= 0 ? valorUnitario : 0,
            descuento: Number.isFinite(descuento) && descuento >= 0 ? descuento : 0,
            es_objeto_imp: esObjetoImp,
            tasa_iva: tasaIva,
            tipo_factor_iva: tipoFactorIva,
            retencion_isr: retencionIsr,
            retencion_isr_tasa: retencionIsrTasa,
            retencion_iva: retencionIva,
            cuenta_predial: cuentaPredial,
            fila_origen: filaExcel,
            errores: rowErrors
        });
    }

    if (partidas.length === 0) {
        throw new Error('El archivo no contiene filas de conceptos debajo de los encabezados.');
    }

    return {
        partidas,
        errores,
        resumen: {
            total_filas: partidas.length,
            filas_con_advertencias: errores.length
        }
    };
};
