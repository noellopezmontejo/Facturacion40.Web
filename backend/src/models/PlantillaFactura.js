import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

export const PlantillaFactura = sequelize.define('PlantillaFactura', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    emisor_id: { type: DataTypes.INTEGER, allowNull: false },
    usuario_id: { type: DataTypes.INTEGER, allowNull: true },
    receptor_id: { type: DataTypes.INTEGER, allowNull: true },
    nombre: { type: DataTypes.STRING(150), allowNull: false },
    descripcion: { type: DataTypes.TEXT, allowNull: true },
    tipo_documento_id: { type: DataTypes.INTEGER, defaultValue: 1 },
    serie: { type: DataTypes.STRING(20), allowNull: true, defaultValue: 'A' },
    uso_cfdi: { type: DataTypes.STRING(5), allowNull: true },
    forma_pago: { type: DataTypes.STRING(5), allowNull: true, defaultValue: '03' },
    metodo_pago: { type: DataTypes.STRING(5), allowNull: true, defaultValue: 'PUE' },
    moneda: { type: DataTypes.STRING(5), allowNull: true, defaultValue: 'MXN' },
    precios_incluyen_iva: { type: DataTypes.BOOLEAN, defaultValue: false },
    conceptos: {
        type: DataTypes.JSON,
        allowNull: false,
        defaultValue: []
    }
}, {
    tableName: 'plantillas_factura',
    timestamps: true
});
